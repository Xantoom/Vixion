//! Fragmented MP4 writer.
//!
//! One fragment per HLS segment, written as it arrives, so a recording can be watched while it
//! records. When it ends, a `mfra` index is appended and the duration is patched into the init,
//! so players seek without scanning the file.
//!
//! The timeline is rebuilt continuous: when the source jumps (an ad was cut out, the encoder
//! restarted, a segment was lost), the next fragment starts where the previous one ended, with
//! the same shift on every track so sound and picture stay together.

use std::fs::File;
use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::Path;

use super::{Sample, Segment, TrackConfig, TrackData, TrackKind, full_box, mp4_box};

/// Movie timescale for the overall duration: milliseconds.
const MOVIE_TIMESCALE: u32 = 1000;
/// A jump larger than this between segments is a discontinuity, in seconds.
const MAX_DRIFT: f64 = 1.0;
const MATRIX: [u32; 9] = [0x0001_0000, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000];

/// A seek index entry: (decode time, moof offset, traf number).
type IndexEntry = (i64, u64, u8);

struct Track {
    id: u32,
    config: TrackConfig,
    /// Added to source decode times.
    offset: i64,
    /// Output decode time after the last sample written or pending.
    end: i64,
    index: Vec<IndexEntry>,
}

struct Fragment {
    /// Per track (by index into `tracks`), samples with output times.
    tracks: Vec<(usize, Vec<Sample>)>,
}

/// What a finished or running recording measures.
#[derive(Debug, Clone, Copy, Default)]
pub struct Progress {
    pub duration_ms: i64,
    pub bytes: u64,
    pub fps: f64,
}

pub struct Writer {
    out: BufWriter<File>,
    position: u64,
    tracks: Vec<Track>,
    sequence: u32,
    /// Byte offset of the duration field of `mehd`, patched at the end.
    duration_at: u64,
    pending: Option<Fragment>,
    /// Source time (seconds) the next segment is expected to start at.
    expected: Option<f64>,
    /// Output seconds shift applied to source times.
    shift: f64,
    video_frames: u64,
    pub discontinuities: u32,
    /// Reopened after a stop: the first segment written is a cut, not the start.
    resumed: bool,
    /// The file before this offset has left the disk cache; up to `queued`, it is being written out.
    uncached: u64,
    queued: u64,
}

/// Written video stays in the disk cache this long (in bytes) behind the end: enough for someone
/// watching live, while the rest of a day of video doesn't sit in memory.
const CACHE_TAIL: u64 = 8 << 20;

fn timescaled(seconds: f64, timescale: u32) -> i64 {
    (seconds * f64::from(timescale)).round() as i64
}

fn start_seconds(track: &TrackData) -> Option<f64> {
    track.samples.first().map(|sample| sample.dts as f64 / f64::from(track.config.timescale))
}

impl Writer {
    /// Creates the file and writes its init segment.
    pub fn create(path: &Path, video: Option<&TrackConfig>, audio: Option<&TrackConfig>) -> std::io::Result<Self> {
        let mut tracks = Vec::new();
        for config in [video, audio].into_iter().flatten() {
            tracks.push(Track {
                id: u32::try_from(tracks.len() + 1).unwrap_or(1),
                config: config.clone(),
                offset: 0,
                end: 0,
                index: Vec::new(),
            });
        }
        let (init, duration_at) = init_segment(&tracks);
        let mut out = BufWriter::with_capacity(1 << 20, File::create(path)?);
        out.write_all(&init)?;
        out.flush()?;
        Ok(Self {
            out,
            position: init.len() as u64,
            tracks,
            sequence: 0,
            duration_at,
            pending: None,
            expected: None,
            shift: 0.0,
            video_frames: 0,
            discontinuities: 0,
            resumed: false,
            uncached: 0,
            queued: 0,
        })
    }

    /// Reopens a recording to write on at its end, as after a restart: its index is dropped
    /// (written again by [`Writer::finish`]) and so is a fragment torn by a crash. The next
    /// segment starts where the file ends, whatever its source time: that is a cut.
    ///
    /// Only the fragment headers are read, never the media, so it is quick on a long recording.
    pub fn resume(path: &Path) -> std::io::Result<Self> {
        let file = std::fs::OpenOptions::new().read(true).write(true).open(path)?;
        let length = file.metadata()?.len();
        let (head, first) = read_head(&file, length)?;
        let init = super::mp4read::parse_init(&head).map_err(|error| invalid(&error.0))?;
        let duration_at = mehd_duration_offset(&head).ok_or_else(|| invalid("no mehd box"))?;
        let mut tracks: Vec<Track> = init
            .tracks
            .iter()
            .map(|t| Track { id: t.id, config: t.config.clone(), offset: 0, end: 0, index: Vec::new() })
            .collect();
        let (mut sequence, mut frames) = (0u32, 0u64);
        let complete = walk(&file, first, length, |fragment| {
            sequence += 1;
            for (number, traf) in trafs(&fragment.moof).into_iter().enumerate() {
                let Some(track) = tracks.iter_mut().find(|track| track.id == traf.id) else { continue };
                track.end = traf.base + traf.duration;
                if track.config.kind == TrackKind::Audio || traf.first_sync {
                    track.index.push((traf.base, fragment.at, u8::try_from(number + 1).unwrap_or(1)));
                }
                if track.config.kind == TrackKind::Video {
                    frames += u64::from(traf.count);
                }
            }
            Ok(())
        })?;
        file.set_len(complete)?;
        let mut out = BufWriter::with_capacity(1 << 20, file);
        out.seek(SeekFrom::Start(complete))?;
        Ok(Self {
            out,
            position: complete,
            tracks,
            sequence,
            duration_at,
            pending: None,
            expected: None,
            shift: 0.0,
            video_frames: frames,
            discontinuities: 0,
            resumed: true,
            uncached: complete,
            queued: complete,
        })
    }

    /// Adds the fragments of another recording of the same tracks after this one's end, moved in
    /// time to follow on: two parts of a broadcast become one file. Its first `skip_ms` are left
    /// out (what both recorded twice). Returns how far, in milliseconds, the other recording's
    /// times moved, and how much of its start was left out.
    pub fn append(&mut self, path: &Path, skip_ms: i64) -> std::io::Result<(i64, i64)> {
        use std::os::unix::fs::FileExt;

        if let Some(pending) = self.pending.take() {
            self.write_fragment(pending)?;
        }
        let file = File::open(path)?;
        let length = file.metadata()?.len();
        let (head, first) = read_head(&file, length)?;
        let init = super::mp4read::parse_init(&head).map_err(|error| invalid(&error.0))?;
        // Their track ids, mapped to ours: the same tracks, configured the same, or nothing.
        let mut ids = Vec::new();
        for theirs in &init.tracks {
            let Some(mine) = self.tracks.iter().position(|track| same_track(&track.config, &theirs.config)) else {
                return Err(invalid("the recordings' tracks differ"));
            };
            ids.push((theirs.id, mine));
        }
        // Each of ours once: two of theirs on one track would mix them up.
        let mut taken: Vec<usize> = ids.iter().map(|(_, mine)| *mine).collect();
        taken.sort_unstable();
        taken.dedup();
        if ids.len() != self.tracks.len() || taken.len() != ids.len() {
            return Err(invalid("the recordings' tracks differ"));
        }
        let written_end = self
            .tracks
            .iter()
            .map(|track| track.end as f64 / f64::from(track.config.timescale))
            .reduce(f64::max)
            .unwrap_or(0.0);
        let mut origin: Option<f64> = None;
        let mut shift: Option<f64> = None;
        let mut skipped = 0.0;
        let mut copy = vec![0u8; 1 << 20];
        walk(&file, first, length, |mut fragment| {
            let infos = trafs(&fragment.moof);
            let mine = |id: u32| ids.iter().find(|(theirs, _)| *theirs == id).map(|(_, mine)| *mine);
            let start = infos
                .iter()
                .filter_map(|traf| {
                    let track = &self.tracks[mine(traf.id)?];
                    Some(traf.base as f64 / f64::from(track.config.timescale))
                })
                .reduce(f64::min)
                .unwrap_or(0.0);
            let origin = *origin.get_or_insert(start);
            if shift.is_none() && (start - origin) * 1000.0 < skip_ms as f64 {
                return Ok(());
            }
            let shift = *shift.get_or_insert_with(|| {
                skipped = start - origin;
                written_end - start
            });
            self.sequence += 1;
            if let Some(slot) = fragment.moof.get_mut(12..16) {
                slot.copy_from_slice(&self.sequence.to_be_bytes());
            }
            let at = self.position;
            for (number, traf) in infos.iter().enumerate() {
                let Some(index) = mine(traf.id) else { continue };
                let track = &mut self.tracks[index];
                // Their fragments name their track ids: renamed to ours, which the init describes.
                let Some(id_slot) = fragment.moof.get_mut(traf.id_at..traf.id_at + 4) else { continue };
                id_slot.copy_from_slice(&track.id.to_be_bytes());
                let base = (traf.base + timescaled(shift, track.config.timescale)).max(0);
                let Some(slot) = fragment.moof.get_mut(traf.time_at..traf.time_at + 8) else { continue };
                slot.copy_from_slice(&u64::try_from(base).unwrap_or(0).to_be_bytes());
                track.end = base + traf.duration;
                if track.config.kind == TrackKind::Audio || traf.first_sync {
                    track.index.push((base, at, u8::try_from(number + 1).unwrap_or(1)));
                }
                if track.config.kind == TrackKind::Video {
                    self.video_frames += u64::from(traf.count);
                }
            }
            let size = 8 + fragment.moof.len() as u64;
            self.out.write_all(&u32::try_from(size).map_err(|_| invalid("moof too large"))?.to_be_bytes())?;
            self.out.write_all(b"moof")?;
            self.out.write_all(&fragment.moof)?;
            let mut from = fragment.at + fragment.moof_header + fragment.moof.len() as u64;
            while from < fragment.end {
                let take = usize::try_from((fragment.end - from).min(copy.len() as u64)).unwrap_or(copy.len());
                file.read_exact_at(&mut copy[..take], from)?;
                self.out.write_all(&copy[..take])?;
                from += take as u64;
            }
            self.position += size + (fragment.end - fragment.at - fragment.moof_header - fragment.moof.len() as u64);
            Ok(())
        })?;
        self.out.flush()?;
        self.discontinuities += 1;
        self.expected = None;
        Ok(((shift.unwrap_or(0.0) * 1000.0).round() as i64, (skipped * 1000.0).round() as i64))
    }

    /// Whether a segment can go in this file: same tracks with the same configuration.
    pub fn accepts(&self, segment: &Segment) -> bool {
        let matches = |kind: TrackKind, data: &Option<TrackData>| match data {
            None => true,
            Some(data) => {
                self.tracks.iter().any(|track| track.config.kind == kind && same_track(&track.config, &data.config))
            }
        };
        matches(TrackKind::Video, &segment.video) && matches(TrackKind::Audio, &segment.audio)
    }

    /// Adds a segment. `discontinuity` forces a new timeline anchor, as after skipped ads.
    /// Returns where the segment starts in the output, in seconds, when the timeline was
    /// re-anchored: the recording maps wall-clock time to video time with these anchors.
    pub fn push(&mut self, segment: Segment, discontinuity: bool) -> std::io::Result<Option<f64>> {
        let parts: Vec<TrackData> =
            [segment.video, segment.audio].into_iter().flatten().filter(|track| !track.samples.is_empty()).collect();
        let Some(start) = parts.iter().filter_map(start_seconds).reduce(f64::min) else { return Ok(None) };
        let end = parts
            .iter()
            .filter_map(|track| {
                let last = track.samples.last()?;
                Some((last.dts + i64::from(last.duration)) as f64 / f64::from(track.config.timescale))
            })
            .reduce(f64::max)
            .unwrap_or(start);

        let jumped = match self.expected {
            None => true,
            Some(expected) => discontinuity || (start - expected).abs() > MAX_DRIFT,
        };
        if jumped {
            let written_end = self
                .tracks
                .iter()
                .map(|track| track.end as f64 / f64::from(track.config.timescale))
                .reduce(f64::max)
                .unwrap_or(0.0);
            if self.expected.is_some() || std::mem::take(&mut self.resumed) {
                self.discontinuities += 1;
            }
            self.shift = written_end - start;
            for track in &mut self.tracks {
                track.offset = timescaled(self.shift, track.config.timescale);
            }
        }
        self.expected = Some(end);

        let mut fragment = Fragment { tracks: Vec::new() };
        for part in parts {
            let Some(index) = self.tracks.iter().position(|track| track.config.kind == part.config.kind) else {
                continue;
            };
            let track = &mut self.tracks[index];
            let mut samples = part.samples;
            let mut previous = None::<i64>;
            for sample in &mut samples {
                sample.dts = (sample.dts + track.offset).max(0);
                // Decode times must grow, even across a sloppy source.
                if let Some(previous) = previous
                    && sample.dts <= previous
                {
                    sample.dts = previous + 1;
                }
                previous = Some(sample.dts);
            }
            fragment.tracks.push((index, samples));
        }

        // The pending fragment's last samples now know when the next ones start.
        if let Some(mut pending) = self.pending.take() {
            if !jumped {
                for (index, samples) in &mut pending.tracks {
                    let next = fragment.tracks.iter().find(|(other, _)| other == index).and_then(|(_, s)| s.first());
                    if let (Some(last), Some(next)) = (samples.last_mut(), next) {
                        let gap = next.dts - last.dts;
                        if gap > 0 && gap < i64::from(self.tracks[*index].config.timescale) * 10 {
                            last.duration = u32::try_from(gap).unwrap_or(last.duration);
                        }
                    }
                }
            }
            self.write_fragment(pending)?;
        }
        for (index, samples) in &fragment.tracks {
            if let Some(last) = samples.last() {
                self.tracks[*index].end = last.dts + i64::from(last.duration);
            }
        }
        self.pending = Some(fragment);
        Ok(jumped.then_some(start + self.shift))
    }

    fn write_fragment(&mut self, fragment: Fragment) -> std::io::Result<()> {
        self.sequence += 1;
        let moof_offset = self.position;
        // Built twice: the second time with the data offsets, which depend on the moof's size.
        let mut moof = self.moof(&fragment, 0);
        moof = self.moof(&fragment, moof.len());
        let payload: usize = fragment.tracks.iter().flat_map(|(_, samples)| samples).map(|s| s.data.len()).sum();
        let mut header = Vec::with_capacity(16);
        if payload + 8 <= u32::MAX as usize {
            header.extend_from_slice(&u32::try_from(payload + 8).unwrap_or(0).to_be_bytes());
            header.extend_from_slice(b"mdat");
        } else {
            header.extend_from_slice(&1u32.to_be_bytes());
            header.extend_from_slice(b"mdat");
            header.extend_from_slice(&(payload as u64 + 16).to_be_bytes());
        }
        self.out.write_all(&moof)?;
        self.out.write_all(&header)?;
        for (traf, (index, samples)) in fragment.tracks.iter().enumerate() {
            for sample in samples {
                self.out.write_all(&sample.data)?;
            }
            let track = &mut self.tracks[*index];
            if let Some(first) = samples.first()
                && (track.config.kind == TrackKind::Audio || first.keyframe)
            {
                track.index.push((first.dts, moof_offset, u8::try_from(traf + 1).unwrap_or(1)));
            }
            if track.config.kind == TrackKind::Video {
                self.video_frames += samples.len() as u64;
            }
        }
        self.position += (moof.len() + header.len() + payload) as u64;
        // Readers following the recording see whole fragments.
        self.out.flush()?;
        self.release_cache();
        Ok(())
    }

    /// Lets the disk cache go behind the end of the file. The recording is written once and read
    /// rarely: kept cached, a day of video would count as the server's memory. What was queued
    /// for writing one step ago is on disk by now, so the kernel can drop it at once.
    fn release_cache(&mut self) {
        if self.position - self.queued < CACHE_TAIL {
            return;
        }
        let file = self.out.get_ref();
        crate::system::start_writeback(file, self.queued, self.position - self.queued);
        if self.queued > self.uncached {
            crate::system::drop_cache(file, self.uncached, self.queued - self.uncached);
        }
        self.uncached = self.queued;
        self.queued = self.position;
    }

    fn moof(&self, fragment: &Fragment, moof_size: usize) -> Vec<u8> {
        let mut body = full_box(b"mfhd", 0, 0, &self.sequence.to_be_bytes());
        let mut data_offset = moof_size + 8;
        for (index, samples) in &fragment.tracks {
            let track = &self.tracks[*index];
            let mut traf = full_box(b"tfhd", 0, 0x02_0000, &track.id.to_be_bytes());
            let base = samples.first().map_or(0, |sample| sample.dts);
            traf.extend_from_slice(&full_box(b"tfdt", 1, 0, &u64::try_from(base).unwrap_or(0).to_be_bytes()));
            let mut run = Vec::with_capacity(8 + samples.len() * 16);
            run.extend_from_slice(&u32::try_from(samples.len()).unwrap_or(0).to_be_bytes());
            run.extend_from_slice(&i32::try_from(data_offset).unwrap_or(0).to_be_bytes());
            for sample in samples {
                run.extend_from_slice(&sample.duration.to_be_bytes());
                run.extend_from_slice(&u32::try_from(sample.data.len()).unwrap_or(0).to_be_bytes());
                let flags: u32 = if sample.keyframe { 0x0200_0000 } else { 0x0101_0000 };
                run.extend_from_slice(&flags.to_be_bytes());
                run.extend_from_slice(&sample.cts_offset.to_be_bytes());
                data_offset += sample.data.len();
            }
            traf.extend_from_slice(&full_box(b"trun", 1, 0x00_0F01, &run));
            body.extend_from_slice(&mp4_box(b"traf", &traf));
        }
        mp4_box(b"moof", &body)
    }

    pub fn progress(&self) -> Progress {
        let duration = self
            .tracks
            .iter()
            .map(|track| track.end as f64 / f64::from(track.config.timescale))
            .reduce(f64::max)
            .unwrap_or(0.0);
        let fps = if duration > 0.0 { self.video_frames as f64 / duration } else { 0.0 };
        Progress { duration_ms: (duration * 1000.0) as i64, bytes: self.position, fps }
    }

    /// Writes what is pending, the seek index and the duration, and syncs the file to disk.
    pub fn finish(mut self) -> std::io::Result<Progress> {
        if let Some(pending) = self.pending.take() {
            self.write_fragment(pending)?;
        }
        let entries: Vec<_> = self.tracks.iter().map(|track| (track.id, track.index.as_slice())).collect();
        let mfra = build_mfra(&entries);
        self.out.write_all(&mfra)?;
        self.position += mfra.len() as u64;

        let progress = self.progress();
        self.out.seek(SeekFrom::Start(self.duration_at))?;
        self.out.write_all(&u64::try_from(progress.duration_ms).unwrap_or(0).to_be_bytes())?;
        self.out.flush()?;
        self.out.get_ref().sync_all()?;
        // On disk now: none of it needs to stay cached.
        crate::system::drop_cache(self.out.get_ref(), 0, 0);
        Ok(progress)
    }
}

/// Makes a recording interrupted by a crash or power cut seekable: drops a torn last fragment,
/// then appends the index and duration a clean finish would have written.
///
/// Like [`Writer::resume`], it reads only box headers and `moof`s, never the media: a recording
/// of many hours is repaired without sitting in memory.
pub fn repair(path: &Path) -> std::io::Result<Progress> {
    let length = std::fs::metadata(path)?.len();
    let file = File::open(path)?;
    if has_index(&file, length)? {
        // Closed cleanly already (the crash came after): its duration is the one written then.
        return Ok(Progress { bytes: length, duration_ms: written_duration(&file, length)?, ..Progress::default() });
    }
    Writer::resume(path)?.finish()
}

/// The duration a clean finish wrote in `mehd`, in milliseconds.
fn written_duration(file: &File, length: u64) -> std::io::Result<i64> {
    use std::os::unix::fs::FileExt;

    let (head, _) = read_head(file, length)?;
    let at = mehd_duration_offset(&head).ok_or_else(|| invalid("no mehd box"))?;
    let mut field = [0u8; 8];
    file.read_exact_at(&mut field, at)?;
    Ok(i64::try_from(u64::from_be_bytes(field)).unwrap_or(0))
}

/// Locates the `mfra` box at the end of a file via its trailing `mfro` size field: `(start, size)`.
fn mfra_bounds(file: &File, length: u64) -> std::io::Result<Option<(u64, u64)>> {
    use std::os::unix::fs::FileExt;

    let Some(size_at) = length.checked_sub(4) else { return Ok(None) };
    let mut size = [0u8; 4];
    file.read_exact_at(&mut size, size_at)?;
    let size = u64::from(u32::from_be_bytes(size));
    let Some(start) = length.checked_sub(size).filter(|_| (16..=64 << 20).contains(&size)) else {
        return Ok(None);
    };
    let mut header = [0u8; 8];
    file.read_exact_at(&mut header, start)?;
    Ok((&header[4..] == b"mfra").then_some((start, size)))
}

/// Whether the file ends with an `mfra`, which its last box, `mfro`, gives the size of.
fn has_index(file: &File, length: u64) -> std::io::Result<bool> {
    Ok(mfra_bounds(file, length)?.is_some())
}

/// Whether samples of one track can go in a file made for the other: the same decoder setup.
/// The names and sizes people read are left out: a file read back may describe them otherwise.
fn same_track(a: &TrackConfig, b: &TrackConfig) -> bool {
    a.kind == b.kind && a.timescale == b.timescale && a.sample_entry == b.sample_entry
}

fn invalid(message: &str) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, message.to_owned())
}

/// A box's kind, size and header length at `position`, if it is whole within `length`.
fn box_at(file: &File, position: u64, length: u64) -> std::io::Result<Option<([u8; 4], u64, u64)>> {
    use std::os::unix::fs::FileExt;

    let mut header = [0u8; 16];
    if position.saturating_add(8) > length {
        return Ok(None);
    }
    file.read_exact_at(&mut header[..8], position)?;
    let mut size = u64::from(u32::from_be_bytes([header[0], header[1], header[2], header[3]]));
    let kind = [header[4], header[5], header[6], header[7]];
    let mut header_len = 8;
    if size == 1 {
        if position.saturating_add(16) > length {
            return Ok(None);
        }
        file.read_exact_at(&mut header[8..16], position + 8)?;
        size = u64::from_be_bytes(header[8..16].try_into().unwrap_or_default());
        header_len = 16;
    }
    // A size read from a damaged file may be anything: the sum must not wrap.
    let whole = position.checked_add(size).is_some_and(|end| end <= length);
    Ok((size >= header_len && whole).then_some((kind, size, header_len)))
}

/// The boxes before the first fragment (the init: `ftyp`, `moov`), and where the fragments start.
fn read_head(file: &File, length: u64) -> std::io::Result<(Vec<u8>, u64)> {
    use std::os::unix::fs::FileExt;

    let mut position = 0;
    while let Some((kind, size, _)) = box_at(file, position, length)? {
        if &kind == b"moof" {
            break;
        }
        position += size;
    }
    if position == 0 || position > 64 << 20 {
        return Err(invalid("no init segment"));
    }
    let mut head = vec![0u8; usize::try_from(position).unwrap_or(0)];
    file.read_exact_at(&mut head, 0)?;
    Ok((head, position))
}

/// A whole fragment of a file: where it starts, its `moof` body, where its `mdat` ends.
struct OnDisk {
    at: u64,
    moof_header: u64,
    moof: Vec<u8>,
    end: u64,
}

/// Reads the fragments from `from` on, up to an index, a torn box or `length`; returns where
/// the last whole fragment ends.
fn walk(
    file: &File,
    from: u64,
    length: u64,
    mut each: impl FnMut(OnDisk) -> std::io::Result<()>,
) -> std::io::Result<u64> {
    use std::os::unix::fs::FileExt;

    let mut position = from;
    let mut complete = from;
    let mut moof: Option<(u64, u64, Vec<u8>)> = None;
    while let Some((kind, size, header_len)) = box_at(file, position, length)? {
        match &kind {
            b"moof" => {
                let mut body = vec![0u8; usize::try_from(size - header_len).unwrap_or(0)];
                file.read_exact_at(&mut body, position + header_len)?;
                moof = Some((position, header_len, body));
            }
            b"mdat" => {
                if let Some((at, moof_header, body)) = moof.take() {
                    each(OnDisk { at, moof_header, moof: body, end: position + size })?;
                    complete = position + size;
                }
            }
            b"mfra" => break,
            _ => {}
        }
        position += size;
    }
    Ok(complete)
}

/// Part of a recording as a file of its own, made while it is sent: new ends around the fragments
/// as they are in the source, but for their times, which start again from zero.
///
/// It starts and ends on whole fragments (a couple of seconds each), since cutting inside one
/// would mean encoding it again.
pub struct Excerpt {
    /// The init segment, with the excerpt's duration.
    pub head: Vec<u8>,
    /// Where the fragments are in the source.
    pub media: std::ops::Range<u64>,
    /// The seek index.
    pub tail: Vec<u8>,
    /// Decode times to write over the source's, by offset in the source, in order.
    times: Vec<(u64, [u8; 8])>,
}

impl Excerpt {
    /// The excerpt of a finished recording that holds everything between two times.
    pub fn new(file: &File, length: u64, start_ms: i64, end_ms: i64) -> std::io::Result<Self> {
        let source = read_playback_index(file, length, None, None)?;
        // The last fragment that starts by `start_ms`, then the others that start before `end_ms`.
        let first = source.fragments.partition_point(|fragment| fragment.0 <= start_ms).saturating_sub(1);
        let last = source.fragments.partition_point(|fragment| fragment.0 < end_ms);
        let (Some(&(_, from, _)), Some(&(_, at, size))) =
            (source.fragments.get(first), last.checked_sub(1).and_then(|last| source.fragments.get(last)))
        else {
            return Err(invalid("nothing to cut there"));
        };
        let (mut head, _) = read_head(file, length)?;
        let init = super::mp4read::parse_init(&head).map_err(|error| invalid(&error.0))?;
        let mut tracks: Vec<(u32, f64, Vec<IndexEntry>)> =
            init.tracks.iter().map(|track| (track.id, f64::from(track.config.timescale.max(1)), Vec::new())).collect();
        let head_length = head.len() as u64;
        let mut origin = None;
        let mut duration = 0.0f64;
        let mut times = Vec::new();
        let end = walk(file, from, at + size, |fragment| {
            let infos = trafs(&fragment.moof);
            let scale = |id: u32| tracks.iter().find(|track| track.0 == id).map(|track| track.1);
            let starts = infos.iter().filter_map(|traf| Some(traf.base as f64 / scale(traf.id)?));
            let origin = *origin.get_or_insert(starts.reduce(f64::min).unwrap_or(0.0));
            for (number, traf) in infos.iter().enumerate() {
                let Some((_, scale, index)) = tracks.iter_mut().find(|track| track.0 == traf.id) else { continue };
                let base = (traf.base - (origin * *scale).round() as i64).max(0);
                duration = duration.max((base + traf.duration) as f64 / *scale);
                times.push((
                    fragment.at + fragment.moof_header + traf.time_at as u64,
                    u64::try_from(base).unwrap_or(0).to_be_bytes(),
                ));
                if traf.first_sync {
                    let at = head_length + fragment.at - from;
                    index.push((base, at, u8::try_from(number + 1).unwrap_or(1)));
                }
            }
            Ok(())
        })?;
        let slot = mehd_duration_offset(&head).and_then(|at| usize::try_from(at).ok());
        let slot = slot.and_then(|at| head.get_mut(at..at + 8)).ok_or_else(|| invalid("no mehd box"))?;
        slot.copy_from_slice(&((duration * f64::from(MOVIE_TIMESCALE)) as u64).to_be_bytes());
        let entries: Vec<_> = tracks.iter().map(|(id, _, index)| (*id, index.as_slice())).collect();
        Ok(Self { head, media: from..end, tail: build_mfra(&entries), times })
    }

    /// Writes the excerpt's times over what was read from the source at `at`.
    pub fn retime(&self, at: u64, bytes: &mut [u8]) {
        let end = at + bytes.len() as u64;
        let first = self.times.partition_point(|(offset, _)| offset + 8 <= at);
        for (offset, time) in self.times[first..].iter().take_while(|(offset, _)| *offset < end) {
            for (place, value) in (*offset..).zip(time) {
                // A read may end in the middle of a time: the next one writes the rest.
                if let Some(byte) = place.checked_sub(at).and_then(|place| bytes.get_mut(usize::try_from(place).ok()?))
                {
                    *byte = *value;
                }
            }
        }
    }
}

/// What a fragment holds of one track, read from its `traf`.
struct TrafInfo {
    id: u32,
    /// Where the track id is written in the `moof` body (the `tfhd`), to give it another.
    id_at: usize,
    /// Decode time of its first sample.
    base: i64,
    /// Where that time is written in the `moof` body (a version 1 `tfdt`), to move it.
    time_at: usize,
    duration: i64,
    count: u32,
    first_sync: bool,
}

/// The tracks of a fragment this writer wrote: version 1 `tfdt`, durations in the `trun`.
fn trafs(moof: &[u8]) -> Vec<TrafInfo> {
    use super::mp4read::boxes;

    let mut found = Vec::new();
    for (kind, traf, traf_at) in boxes(moof) {
        if &kind != b"traf" {
            continue;
        }
        let (mut id, mut id_at, mut base, mut time_at) = (None, 0, None, 0);
        let (mut duration, mut count, mut first_sync) = (0i64, 0, true);
        for (kind, body, at) in boxes(traf) {
            match &kind {
                b"tfhd" => {
                    id = body.get(4..8).map(|b| u32::from_be_bytes(b.try_into().unwrap_or_default()));
                    // Box header, traf header, tfhd header, version and flags.
                    id_at = traf_at + 8 + at + 8 + 4;
                }
                b"tfdt" if body.first() == Some(&1) => {
                    base = body.get(4..12).map(|b| u64::from_be_bytes(b.try_into().unwrap_or_default()));
                    time_at = traf_at + 8 + at + 8 + 4;
                }
                b"trun" => {
                    first_sync = first_sample_is_sync(body).unwrap_or(true);
                    let flags = u32::from_be_bytes(body.get(0..4).and_then(|b| b.try_into().ok()).unwrap_or_default())
                        & 0x00FF_FFFF;
                    count = u32::from_be_bytes(body.get(4..8).and_then(|b| b.try_into().ok()).unwrap_or_default());
                    let mut at = 8 + if flags & 0x01 != 0 { 4 } else { 0 } + if flags & 0x04 != 0 { 4 } else { 0 };
                    let per_sample = [0x100, 0x200, 0x400, 0x800].iter().filter(|bit| flags & **bit != 0).count() * 4;
                    if flags & 0x100 != 0 {
                        for _ in 0..count {
                            let Some(value) = body.get(at..at + 4) else { break };
                            duration += i64::from(u32::from_be_bytes(value.try_into().unwrap_or_default()));
                            at += per_sample;
                        }
                    }
                }
                _ => {}
            }
        }
        if let (Some(id), Some(base)) = (id, base) {
            found.push(TrafInfo {
                id,
                id_at,
                base: i64::try_from(base).unwrap_or(0),
                time_at,
                duration,
                count,
                first_sync,
            });
        }
    }
    found
}

/// Index of a recording's fragments for native MSE playback, HLS byte-range playlists and
/// single-keyframe timeline previews.
#[derive(Debug, Clone)]
pub struct PlaybackIndex {
    /// Byte length of the init segment (`ftyp` + `moov`).
    pub init_end: u64,
    /// Recording duration in milliseconds.
    pub duration_ms: i64,
    /// RFC 6381 MIME string for `MediaSource.isTypeSupported`.
    pub mime: String,
    /// Video and optional audio `(track_id, timescale)`, cached so `?frame=<offset>` skips reparsing `moov`.
    pub video_track: Option<(u32, u32)>,
    pub audio_track: Option<(u32, u32)>,
    /// Each fragment as `(time_ms, byte_offset, byte_len)`.
    pub fragments: Vec<(i64, u64, u64)>,
}

/// Compact wire format for `?index=1`: delta-encoded timestamps and byte lengths (offsets are
/// cumulative from `init_end`, with `jumps` only when a non-contiguous gap exists).
#[derive(serde::Serialize)]
struct WireIndex<'a> {
    init_end: u64,
    duration_ms: i64,
    mime: &'a str,
    dt: Vec<i64>,
    len: Vec<u64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    jumps: Vec<(usize, u64)>,
}

impl PlaybackIndex {
    /// Serializes the index into the compact delta-encoded JSON wire format.
    pub fn to_wire_json(&self) -> Result<Vec<u8>, serde_json::Error> {
        let mut dt = Vec::with_capacity(self.fragments.len());
        let mut len = Vec::with_capacity(self.fragments.len());
        let mut jumps = Vec::new();
        let mut prev_t = 0i64;
        let mut expected_offset = self.init_end;
        for (i, &(t, offset, size)) in self.fragments.iter().enumerate() {
            dt.push(t - prev_t);
            prev_t = t;
            if offset != expected_offset {
                jumps.push((i, offset));
            }
            len.push(size);
            expected_offset = offset + size;
        }
        serde_json::to_vec(&WireIndex {
            init_end: self.init_end,
            duration_ms: self.duration_ms,
            mime: &self.mime,
            dt,
            len,
            jumps,
        })
    }
}

/// Parses `(time_ticks, moof_offset)` entries for `track_id` from an `mfra` box body.
fn parse_tfra_entries(mfra_body: &[u8], track_id: u32) -> Vec<(u64, u64)> {
    use super::mp4read::{be_u32, be_u64, boxes};

    for (kind, body, _) in boxes(mfra_body) {
        if &kind != b"tfra" || body.len() < 16 || be_u32(body, 4) != Some(track_id) {
            continue;
        }
        let version = body[0];
        let sizes = be_u32(body, 8).unwrap_or(0);
        let suffix_len = ((((sizes >> 4) & 3) + 1) + (((sizes >> 2) & 3) + 1) + ((sizes & 3) + 1)) as usize;
        let count = be_u32(body, 12).unwrap_or(0) as usize;
        let time_len = if version == 1 { 8 } else { 4 };
        let stride = time_len * 2 + suffix_len;
        let mut out = Vec::with_capacity(count.min(200_000));
        for i in 0..count {
            let at = 16 + i * stride;
            if at + stride > body.len() {
                break;
            }
            let pair = if version == 1 {
                be_u64(body, at).zip(be_u64(body, at + 8))
            } else {
                be_u32(body, at).map(u64::from).zip(be_u32(body, at + 4).map(u64::from))
            };
            if let Some(entry) = pair {
                out.push(entry);
            }
        }
        return out;
    }
    Vec::new()
}

/// Reads the `mfra` box at the end of a finished recording: returns `(mfra_start_offset, mfra_body)`.
fn read_mfra(file: &File, length: u64) -> std::io::Result<Option<(u64, Vec<u8>)>> {
    use std::os::unix::fs::FileExt;

    let Some((start, size)) = mfra_bounds(file, length)? else { return Ok(None) };
    let mut body = vec![0u8; usize::try_from(size - 8).unwrap_or(0)];
    file.read_exact_at(&mut body, start + 8)?;
    Ok(Some((start, body)))
}

/// Builds a [`PlaybackIndex`] from the file's init segment and `mfra` (or a live `mfra` buffer).
pub fn read_playback_index(
    file: &File,
    length: u64,
    live_mfra: Option<&[u8]>,
    live_end: Option<u64>,
) -> std::io::Result<PlaybackIndex> {
    let (head, init_end) = read_head(file, length)?;
    let init = super::mp4read::parse_init(&head).map_err(|error| invalid(&error.0))?;
    let mime = init.mse_mime();
    let primary = init
        .tracks
        .iter()
        .find(|track| track.config.kind == TrackKind::Video)
        .or_else(|| init.tracks.first())
        .ok_or_else(|| invalid("no tracks"))?;
    let timescale = u64::from(primary.config.timescale.max(1));

    let (media_end, raw_entries) = if let Some(mfra) = live_mfra {
        let body = mfra.get(8..).unwrap_or(&[]);
        (live_end.unwrap_or(length), parse_tfra_entries(body, primary.id))
    } else if let Some((mfra_start, mfra_body)) = read_mfra(file, length)? {
        (mfra_start, parse_tfra_entries(&mfra_body, primary.id))
    } else {
        // Fallback for an unindexed file: walk fragment headers.
        let mut entries = Vec::new();
        let end = walk(file, init_end, length, |fragment| {
            if let Some(traf) = trafs(&fragment.moof).into_iter().find(|t| t.id == primary.id) {
                entries.push((u64::try_from(traf.base).unwrap_or(0), fragment.at));
            }
            Ok(())
        })?;
        (end, entries)
    };

    let mut fragments = Vec::with_capacity(raw_entries.len());
    for (index, &(time_ticks, offset)) in raw_entries.iter().enumerate() {
        let next = raw_entries.get(index + 1).map_or(media_end, |&(_, next_offset)| next_offset);
        if next <= offset || offset < init_end || next > media_end {
            continue;
        }
        let time_ms = i64::try_from(time_ticks.saturating_mul(1000) / timescale).unwrap_or(0);
        fragments.push((time_ms, offset, next - offset));
    }

    let mehd_ms = mehd_duration_offset(&head)
        .and_then(|at| usize::try_from(at).ok())
        .and_then(|at| head.get(at..at + 8))
        .map(|bytes| i64::try_from(u64::from_be_bytes(bytes.try_into().unwrap_or_default())).unwrap_or(0))
        .unwrap_or(0);
    // While recording, the header still says how long the recording was when it last stopped.
    let duration_ms = if live_mfra.is_none() && mehd_ms > 0 {
        mehd_ms
    } else {
        fragments.last().map_or(0, |&(time_ms, _, _)| time_ms + 2000)
    };

    let video_track = init
        .tracks
        .iter()
        .find(|track| track.config.kind == TrackKind::Video)
        .map(|track| (track.id, track.config.timescale));
    let audio_track = init
        .tracks
        .iter()
        .find(|track| track.config.kind == TrackKind::Audio)
        .map(|track| (track.id, track.config.timescale));

    Ok(PlaybackIndex { init_end, duration_ms, mime, video_track, audio_track, fragments })
}

/// Extracts the first video keyframe (plus the first audio sample when present, ~300 bytes) of the
/// fragment at `offset` as a minimal, standalone single-frame fMP4 fragment (`moof` + `mdat`).
/// Including the first audio sample ensures browsers' MSE `SourceBuffer` marks `t = 0` as ready.
pub fn extract_keyframe_fragment(file: &File, length: u64, offset: u64) -> std::io::Result<Vec<u8>> {
    let (head, init_end) = read_head(file, length)?;
    let init = super::mp4read::parse_init(&head).map_err(|error| invalid(&error.0))?;
    let video = init
        .tracks
        .iter()
        .find(|track| track.config.kind == TrackKind::Video)
        .ok_or_else(|| invalid("no video track"))?;
    let audio = init
        .tracks
        .iter()
        .find(|track| track.config.kind == TrackKind::Audio)
        .map(|track| (track.id, track.config.timescale));
    extract_keyframe_fragment_fast(file, length, offset, init_end, (video.id, video.config.timescale), audio)
}

/// Reads the first sample's `(data_offset, duration, size)` from a `traf` box in `moof_body`.
fn first_sample_in_moof(moof_body: &[u8], track_id: u32, fallback_duration: u32) -> Option<(i32, u32, u32)> {
    use super::mp4read::boxes;

    for (box_kind, traf, _) in boxes(moof_body) {
        if &box_kind != b"traf" {
            continue;
        }
        let mut id = None;
        let mut sample_info = None;
        for (child_kind, body, _) in boxes(traf) {
            match &child_kind {
                b"tfhd" => id = body.get(4..8).map(|b| u32::from_be_bytes(b.try_into().unwrap_or_default())),
                b"trun" if body.len() >= 12 => {
                    let flags = u32::from_be_bytes([body[0], body[1], body[2], body[3]]) & 0x00FF_FFFF;
                    let count = u32::from_be_bytes([body[4], body[5], body[6], body[7]]);
                    if count == 0 || flags & 0x01 == 0 || flags & 0x200 == 0 {
                        continue;
                    }
                    let mut at = 8;
                    let data_offset = i32::from_be_bytes([body[at], body[at + 1], body[at + 2], body[at + 3]]);
                    at += 4;
                    if flags & 0x04 != 0 {
                        at += 4;
                    }
                    let duration = if flags & 0x100 != 0 {
                        let Some(bytes) = body.get(at..at + 4) else { continue };
                        let d = u32::from_be_bytes(bytes.try_into().unwrap_or_default());
                        at += 4;
                        d
                    } else {
                        fallback_duration
                    };
                    let Some(size_bytes) = body.get(at..at + 4) else { continue };
                    let size = u32::from_be_bytes(size_bytes.try_into().unwrap_or_default());
                    sample_info = Some((data_offset, duration, size));
                }
                _ => {}
            }
        }
        if id == Some(track_id) {
            return sample_info;
        }
    }
    None
}

/// Same as [`extract_keyframe_fragment`], skipping the `moov` read when init metadata is already cached.
pub fn extract_keyframe_fragment_fast(
    file: &File,
    length: u64,
    offset: u64,
    init_end: u64,
    video_track: (u32, u32),
    audio_track: Option<(u32, u32)>,
) -> std::io::Result<Vec<u8>> {
    use std::os::unix::fs::FileExt;

    if offset < init_end || offset >= length {
        return Err(invalid("fragment offset out of range"));
    }

    let Some((kind, moof_size, moof_header)) = box_at(file, offset, length)? else {
        return Err(invalid("no box at offset"));
    };
    if &kind != b"moof" || moof_size > 4 << 20 {
        return Err(invalid("expected moof at offset"));
    }
    let mdat_at = offset + moof_size;
    let Some((mdat_kind, mdat_size, _)) = box_at(file, mdat_at, length)? else {
        return Err(invalid("missing mdat after moof"));
    };
    if &mdat_kind != b"mdat" {
        return Err(invalid("expected mdat after moof"));
    }
    let mdat_end = mdat_at + mdat_size;

    let mut moof_body = vec![0u8; usize::try_from(moof_size - moof_header).unwrap_or(0)];
    file.read_exact_at(&mut moof_body, offset + moof_header)?;

    let read_sample = |data_offset: i32, sample_size: u32| -> std::io::Result<Vec<u8>> {
        let start = u64::try_from(i64::try_from(offset).unwrap_or(0) + i64::from(data_offset))
            .map_err(|_| invalid("negative data_offset"))?;
        let end = start.checked_add(u64::from(sample_size)).ok_or_else(|| invalid("sample overflow"))?;
        if sample_size == 0 || sample_size > 16 << 20 || start < mdat_at || end > mdat_end {
            return Err(invalid("sample outside mdat"));
        }
        let mut payload = vec![0u8; sample_size as usize];
        file.read_exact_at(&mut payload, start)?;
        Ok(payload)
    };

    let (v_off, v_dur, v_size) = first_sample_in_moof(&moof_body, video_track.0, video_track.1 / 30)
        .ok_or_else(|| invalid("video keyframe not found in moof"))?;
    let v_payload = read_sample(v_off, v_size)?;

    let mut tracks: Vec<(u32, u32, Vec<u8>)> = vec![(video_track.0, v_dur.max(1), v_payload)];
    if let Some((a_id, a_scale)) = audio_track
        && let Some((a_off, a_dur, a_size)) = first_sample_in_moof(&moof_body, a_id, a_scale / 50)
        && let Ok(a_payload) = read_sample(a_off, a_size)
    {
        tracks.push((a_id, a_dur.max(1), a_payload));
    }

    // Build a minimal single-frame fMP4 fragment with base time 0 on every track so MSE marks
    // t = 0 ready immediately without waiting for missing audio.
    let build_moof = |moof_len: usize| {
        let mut body = full_box(b"mfhd", 0, 0, &1u32.to_be_bytes());
        let mut data_offset = moof_len + 8;
        for (track_id, duration, payload) in &tracks {
            let mut traf = full_box(b"tfhd", 0, 0x02_0000, &track_id.to_be_bytes());
            traf.extend_from_slice(&full_box(b"tfdt", 1, 0, &0u64.to_be_bytes()));
            let mut run = Vec::with_capacity(24);
            run.extend_from_slice(&1u32.to_be_bytes());
            run.extend_from_slice(&i32::try_from(data_offset).unwrap_or(0).to_be_bytes());
            run.extend_from_slice(&duration.to_be_bytes());
            run.extend_from_slice(&u32::try_from(payload.len()).unwrap_or(0).to_be_bytes());
            run.extend_from_slice(&0x0200_0000u32.to_be_bytes());
            run.extend_from_slice(&0i32.to_be_bytes());
            traf.extend_from_slice(&full_box(b"trun", 1, 0x00_0F01, &run));
            body.extend_from_slice(&mp4_box(b"traf", &traf));
            data_offset += payload.len();
        }
        mp4_box(b"moof", &body)
    };
    let size = build_moof(0).len();
    let mut out = build_moof(size);
    let total_payload: usize = tracks.iter().map(|(_, _, p)| p.len()).sum();
    let mdat_len = u32::try_from(8 + total_payload).map_err(|_| invalid("keyframe too large"))?;
    out.extend_from_slice(&mdat_len.to_be_bytes());
    out.extend_from_slice(b"mdat");
    for (_, _, payload) in &tracks {
        out.extend_from_slice(payload);
    }
    Ok(out)
}

/// The `mfra` box: per track, the time and place of each fragment a reader can start from.
fn build_mfra(tracks: &[(u32, &[IndexEntry])]) -> Vec<u8> {
    let mut mfra = Vec::new();
    for &(id, index) in tracks {
        let mut body = Vec::with_capacity(12 + index.len() * 19);
        body.extend_from_slice(&id.to_be_bytes());
        body.extend_from_slice(&0u32.to_be_bytes()); // one byte each for traf, trun and sample numbers
        body.extend_from_slice(&u32::try_from(index.len()).unwrap_or(0).to_be_bytes());
        for &(time, offset, traf) in index {
            body.extend_from_slice(&u64::try_from(time).unwrap_or(0).to_be_bytes());
            body.extend_from_slice(&offset.to_be_bytes());
            body.extend_from_slice(&[traf, 1, 1]);
        }
        mfra.extend_from_slice(&full_box(b"tfra", 1, 0, &body));
    }
    let mfro_size = 16u32;
    let total = u32::try_from(mfra.len() + 8 + mfro_size as usize).unwrap_or(0);
    mfra.extend_from_slice(&full_box(b"mfro", 0, 0, &total.to_be_bytes()));
    mp4_box(b"mfra", &mfra)
}

/// The seek index of a recording still being written, built from its fragments on disk.
///
/// A file being recorded has no `mfra` yet, so a player would have to walk every fragment to
/// seek in it. The media server serves the file cut after its last whole fragment, followed by
/// this index, which makes it a complete file to the player.
#[derive(Default)]
pub struct FragmentIndex {
    /// End of the last whole fragment read.
    pub complete: u64,
    tracks: Vec<(u32, Vec<IndexEntry>)>,
}

impl FragmentIndex {
    /// Reads the fragments written since the last call, up to `length` bytes of the file.
    pub fn extend(&mut self, file: &File, length: u64) -> std::io::Result<()> {
        use std::os::unix::fs::FileExt;

        let mut position = self.complete;
        let mut moof: Option<(u64, Vec<u8>)> = None;
        while let Some((kind, size, header_len)) = box_at(file, position, length)? {
            match &kind {
                b"moof" => {
                    let mut body = vec![0u8; usize::try_from(size - header_len).unwrap_or(0)];
                    file.read_exact_at(&mut body, position + header_len)?;
                    moof = Some((position, body));
                }
                b"mdat" => {
                    if let Some((offset, body)) = moof.take() {
                        self.add_fragment(offset, &body);
                    }
                    self.complete = position + size;
                }
                b"mfra" => break,
                _ => {
                    if moof.is_none() {
                        self.complete = position + size;
                    }
                }
            }
            position += size;
        }
        Ok(())
    }

    fn add_fragment(&mut self, offset: u64, moof: &[u8]) {
        use super::mp4read::boxes;

        let trafs = boxes(moof).filter(|(kind, _, _)| kind == b"traf");
        for (number, (_, traf, _)) in trafs.enumerate() {
            let mut id = None;
            let mut time = None;
            let mut keyframe = true;
            for (kind, body, _) in boxes(traf) {
                match &kind {
                    b"tfhd" => id = body.get(4..8).map(|b| u32::from_be_bytes(b.try_into().unwrap_or_default())),
                    b"tfdt" => {
                        time = if body.first() == Some(&1) {
                            body.get(4..12).map(|b| u64::from_be_bytes(b.try_into().unwrap_or_default()))
                        } else {
                            body.get(4..8).map(|b| u64::from(u32::from_be_bytes(b.try_into().unwrap_or_default())))
                        };
                    }
                    b"trun" => keyframe = first_sample_is_sync(body).unwrap_or(true),
                    _ => {}
                }
            }
            let (Some(id), Some(time)) = (id, time) else { continue };
            let slot = match self.tracks.iter().position(|(track, _)| *track == id) {
                Some(slot) => slot,
                None => {
                    self.tracks.push((id, Vec::new()));
                    self.tracks.len() - 1
                }
            };
            // Audio fragments always start cleanly; video ones only on a keyframe.
            if keyframe {
                let traf = u8::try_from(number + 1).unwrap_or(1);
                self.tracks[slot].1.push((i64::try_from(time).unwrap_or(0), offset, traf));
            }
        }
    }

    pub fn mfra(&self) -> Vec<u8> {
        let entries: Vec<_> = self.tracks.iter().map(|(id, index)| (*id, index.as_slice())).collect();
        build_mfra(&entries)
    }
}

/// Whether a `trun`'s first sample is a sync sample, from its flags (first-sample or per-sample).
fn first_sample_is_sync(trun: &[u8]) -> Option<bool> {
    let flags = u32::from_be_bytes(trun.get(0..4)?.try_into().ok()?) & 0x00FF_FFFF;
    let mut at = 8;
    if flags & 0x01 != 0 {
        at += 4;
    }
    let sample_flags = if flags & 0x04 != 0 {
        u32::from_be_bytes(trun.get(at..at + 4)?.try_into().ok()?)
    } else if flags & 0x400 != 0 {
        if flags & 0x100 != 0 {
            at += 4;
        }
        if flags & 0x200 != 0 {
            at += 4;
        }
        u32::from_be_bytes(trun.get(at..at + 4)?.try_into().ok()?)
    } else {
        // No flags here: the track's defaults apply, which a reader can't see from the fragment.
        return None;
    };
    Some(sample_flags & 0x0001_0000 == 0)
}

/// Where the duration field of `moov/mvex/mehd` (version 1) is in a file.
fn mehd_duration_offset(data: &[u8]) -> Option<u64> {
    use super::mp4read::boxes;

    let (_, moov, moov_at) = boxes(data).find(|(kind, _, _)| kind == b"moov")?;
    let (_, mvex, mvex_at) = boxes(moov).find(|(kind, _, _)| kind == b"mvex")?;
    let (_, mehd, mehd_at) = boxes(mvex).find(|(kind, _, _)| kind == b"mehd")?;
    (mehd.first() == Some(&1)).then_some((moov_at + 8 + mvex_at + 8 + mehd_at + 12) as u64)
}

fn init_segment(tracks: &[Track]) -> (Vec<u8>, u64) {
    let mut ftyp = Vec::new();
    ftyp.extend_from_slice(b"isom");
    ftyp.extend_from_slice(&0x200u32.to_be_bytes());
    for brand in [b"isom", b"iso6", b"mp41"] {
        ftyp.extend_from_slice(brand);
    }
    let ftyp = mp4_box(b"ftyp", &ftyp);

    let mut mvhd = Vec::with_capacity(96);
    mvhd.extend_from_slice(&[0; 8]); // creation and modification times
    mvhd.extend_from_slice(&MOVIE_TIMESCALE.to_be_bytes());
    mvhd.extend_from_slice(&0u32.to_be_bytes()); // duration: in mehd
    mvhd.extend_from_slice(&0x0001_0000u32.to_be_bytes()); // rate
    mvhd.extend_from_slice(&0x0100u16.to_be_bytes()); // volume
    mvhd.extend_from_slice(&[0; 10]);
    for value in MATRIX {
        mvhd.extend_from_slice(&value.to_be_bytes());
    }
    mvhd.extend_from_slice(&[0; 24]);
    mvhd.extend_from_slice(&u32::try_from(tracks.len() + 1).unwrap_or(1).to_be_bytes());
    let mut moov = full_box(b"mvhd", 0, 0, &mvhd);

    for track in tracks {
        moov.extend_from_slice(&trak(track));
    }

    // mvex: mehd first, so its duration field sits at a known place.
    let mut mvex = Vec::new();
    let mehd = full_box(b"mehd", 1, 0, &0u64.to_be_bytes());
    let mehd_in_mvex = mvex.len();
    mvex.extend_from_slice(&mehd);
    for track in tracks {
        let mut trex = Vec::with_capacity(20);
        trex.extend_from_slice(&track.id.to_be_bytes());
        trex.extend_from_slice(&1u32.to_be_bytes());
        trex.extend_from_slice(&[0; 12]);
        mvex.extend_from_slice(&full_box(b"trex", 0, 0, &trex));
    }
    let mvex_in_moov = moov.len();
    moov.extend_from_slice(&mp4_box(b"mvex", &mvex));
    let moov = mp4_box(b"moov", &moov);

    // ftyp, moov header (8), position in moov, mvex header (8), position in mvex, mehd header (12).
    let duration_at = ftyp.len() + 8 + mvex_in_moov + 8 + mehd_in_mvex + 12;
    let mut out = ftyp;
    out.extend_from_slice(&moov);
    (out, duration_at as u64)
}

fn trak(track: &Track) -> Vec<u8> {
    let video = track.config.kind == TrackKind::Video;
    let mut tkhd = Vec::with_capacity(80);
    tkhd.extend_from_slice(&[0; 8]);
    tkhd.extend_from_slice(&track.id.to_be_bytes());
    tkhd.extend_from_slice(&[0; 4]);
    tkhd.extend_from_slice(&0u32.to_be_bytes()); // duration
    tkhd.extend_from_slice(&[0; 8]);
    tkhd.extend_from_slice(&0u16.to_be_bytes()); // layer
    tkhd.extend_from_slice(&0u16.to_be_bytes()); // alternate group
    tkhd.extend_from_slice(&(if video { 0u16 } else { 0x0100 }).to_be_bytes());
    tkhd.extend_from_slice(&[0; 2]);
    for value in MATRIX {
        tkhd.extend_from_slice(&value.to_be_bytes());
    }
    tkhd.extend_from_slice(&(track.config.width << 16).to_be_bytes());
    tkhd.extend_from_slice(&(track.config.height << 16).to_be_bytes());
    let tkhd = full_box(b"tkhd", 0, 0x3, &tkhd);

    let mut mdhd = Vec::with_capacity(20);
    mdhd.extend_from_slice(&[0; 8]);
    mdhd.extend_from_slice(&track.config.timescale.to_be_bytes());
    mdhd.extend_from_slice(&0u32.to_be_bytes());
    mdhd.extend_from_slice(&0x55C4u16.to_be_bytes()); // und
    mdhd.extend_from_slice(&[0; 2]);
    let mdhd = full_box(b"mdhd", 0, 0, &mdhd);

    let mut hdlr = vec![0; 4];
    hdlr.extend_from_slice(if video { b"vide" } else { b"soun" });
    hdlr.extend_from_slice(&[0; 12]);
    hdlr.extend_from_slice(if video { b"Video\0" } else { b"Audio\0" });
    let hdlr = full_box(b"hdlr", 0, 0, &hdlr);

    let header = if video { full_box(b"vmhd", 0, 1, &[0; 8]) } else { full_box(b"smhd", 0, 0, &[0; 4]) };
    let dref = full_box(b"dref", 0, 0, &[&1u32.to_be_bytes()[..], &full_box(b"url ", 0, 1, &[])].concat());
    let dinf = mp4_box(b"dinf", &dref);
    let mut stsd = 1u32.to_be_bytes().to_vec();
    stsd.extend_from_slice(&track.config.sample_entry);
    let mut stbl = full_box(b"stsd", 0, 0, &stsd);
    stbl.extend_from_slice(&full_box(b"stts", 0, 0, &0u32.to_be_bytes()));
    stbl.extend_from_slice(&full_box(b"stsc", 0, 0, &0u32.to_be_bytes()));
    stbl.extend_from_slice(&full_box(b"stsz", 0, 0, &[0; 8]));
    stbl.extend_from_slice(&full_box(b"stco", 0, 0, &0u32.to_be_bytes()));
    let minf = mp4_box(b"minf", &[header, dinf, mp4_box(b"stbl", &stbl)].concat());
    let mdia = mp4_box(b"mdia", &[mdhd, hdlr, minf].concat());
    mp4_box(b"trak", &[tkhd, mdia].concat())
}

#[cfg(test)]
mod tests {
    use bytes::Bytes;

    use super::super::mp4read;
    use super::*;

    fn track(kind: TrackKind, timescale: u32, entry: &[u8; 4], start: i64, step: u32, count: usize) -> TrackData {
        TrackData {
            config: TrackConfig {
                kind,
                timescale,
                sample_entry: mp4_box(entry, &[0; 28]),
                codec: "test",
                width: 0,
                height: 0,
                sample_rate: 0,
                channels: 0,
            },
            samples: (0..count)
                .map(|index| Sample {
                    dts: start + i64::try_from(index).unwrap_or(0) * i64::from(step),
                    cts_offset: 0,
                    duration: step,
                    keyframe: index == 0,
                    data: Bytes::from(vec![u8::try_from(index).unwrap_or(0); 10]),
                })
                .collect(),
        }
    }

    /// Segments written then read back keep their samples, and a jump in source time closes up.
    #[test]
    fn round_trips_and_closes_gaps() {
        let dir = std::env::temp_dir().join(format!("vixion-fmp4-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("out.mp4");
        let first = Segment {
            video: Some(track(TrackKind::Video, 90_000, b"avc1", 900_000, 3000, 60)),
            audio: Some(track(TrackKind::Audio, 48_000, b"mp4a", 480_000, 1024, 94)),
        };
        // Thirty seconds later in the source: an ad was cut.
        let second = Segment {
            video: Some(track(TrackKind::Video, 90_000, b"avc1", 900_000 + 180_000 + 2_700_000, 3000, 60)),
            audio: Some(track(TrackKind::Audio, 48_000, b"mp4a", 480_000 + 96_256 + 1_440_000, 1024, 94)),
        };
        let mut writer =
            Writer::create(&path, first.video.as_ref().map(|t| &t.config), first.audio.as_ref().map(|t| &t.config))
                .expect("create");
        writer.push(first, false).expect("first");
        writer.push(second, false).expect("second");
        assert_eq!(writer.discontinuities, 1);
        let progress = writer.finish().expect("finish");
        assert!((3_900..4_100).contains(&progress.duration_ms), "{}", progress.duration_ms);

        let file = std::fs::read(&path).expect("read back");
        let init = mp4read::parse_init(&file).expect("init");
        assert_eq!(init.tracks.len(), 2);
        let segment = mp4read::demux(&bytes::Bytes::from(file.clone()), &init).expect("demux");
        let video = segment.video.expect("video");
        assert_eq!(video.samples.len(), 120);
        assert_eq!(video.samples[0].dts, 0);
        // The second segment follows the first one's end (audio ends 5 ms after the picture).
        assert!((180_000..=181_000).contains(&video.samples[60].dts), "{}", video.samples[60].dts);
        assert!(boxes_contain(&file, b"mfra"));

        // The index rebuilt from the fragments, as for a recording still running, is the one written.
        let (_, written, mfra_at) = mp4read::boxes(&file).find(|(k, _, _)| k == b"mfra").expect("mfra");
        let mut index = FragmentIndex::default();
        index.extend(&std::fs::File::open(&path).expect("open"), mfra_at as u64).expect("index");
        assert_eq!(index.complete, mfra_at as u64);
        assert_eq!(&index.mfra()[8..], written);

        // A file cut in the middle of its last fragment is repaired up to the fragment before.
        let without_index =
            file.len() - mp4read::boxes(&file).find(|(k, _, _)| k == b"mfra").map_or(0, |(_, b, _)| b.len() + 8);
        std::fs::write(&path, &file[..without_index - 100]).expect("truncate");
        let repaired = repair(&path).expect("repair");
        assert!((1_900..2_100).contains(&repaired.duration_ms), "{}", repaired.duration_ms);
        // A file with its index is left as it is, and tells the duration it was closed with.
        let length = std::fs::metadata(&path).expect("metadata").len();
        let again = repair(&path).expect("again");
        assert_eq!(again.bytes, length);
        assert_eq!(again.duration_ms, repaired.duration_ms);
        assert_eq!(std::fs::metadata(&path).expect("metadata").len(), length);
        std::fs::remove_dir_all(&dir).ok();
    }

    fn segment(video_start: i64, audio_start: i64) -> Segment {
        Segment {
            video: Some(track(TrackKind::Video, 90_000, b"avc1", video_start, 3000, 60)),
            audio: Some(track(TrackKind::Audio, 48_000, b"mp4a", audio_start, 1024, 94)),
        }
    }

    fn create(path: &Path, first: &Segment) -> Writer {
        Writer::create(path, first.video.as_ref().map(|t| &t.config), first.audio.as_ref().map(|t| &t.config))
            .expect("create")
    }

    /// A recording stopped then reopened goes on in the same file, after a cut.
    #[test]
    fn resumes_a_finished_recording() {
        let dir = std::env::temp_dir().join(format!("vixion-resume-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("out.mp4");
        let mut writer = create(&path, &segment(0, 0));
        writer.push(segment(0, 0), false).expect("first");
        writer.finish().expect("finish");

        let mut writer = Writer::resume(&path).expect("resume");
        // A new session: the source clock is anywhere.
        let later = segment(54_000_000, 28_800_000);
        assert!(writer.accepts(&later));
        let anchor = writer.push(later, false).expect("push").expect("a new anchor");
        assert!((1.9..2.1).contains(&anchor), "{anchor}");
        assert_eq!(writer.discontinuities, 1);
        let progress = writer.finish().expect("finish");
        assert!((3_900..4_100).contains(&progress.duration_ms), "{}", progress.duration_ms);

        let file = std::fs::read(&path).expect("read back");
        assert_eq!(mp4read::boxes(&file).filter(|(k, _, _)| k == b"mfra").count(), 1);
        let init = mp4read::parse_init(&file).expect("init");
        let video = mp4read::demux(&bytes::Bytes::from(file.clone()), &init).expect("demux").video.expect("video");
        assert_eq!(video.samples.len(), 120);
        assert!((180_000..=181_000).contains(&video.samples[60].dts), "{}", video.samples[60].dts);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Two parts of a broadcast become one file, the second following the first.
    #[test]
    fn appends_another_recording() {
        let dir = std::env::temp_dir().join(format!("vixion-append-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let (one, two) = (dir.join("one.mp4"), dir.join("two.mp4"));
        let mut writer = create(&one, &segment(0, 0));
        writer.push(segment(0, 0), false).expect("one");
        writer.finish().expect("finish one");
        let mut writer = create(&two, &segment(0, 0));
        writer.push(segment(0, 0), false).expect("two");
        writer.push(segment(180_000, 96_256), false).expect("two more");
        writer.finish().expect("finish two");

        let mut writer = Writer::resume(&one).expect("resume");
        let (shift, skipped) = writer.append(&two, 0).expect("append");
        assert!((1_990..2_010).contains(&shift), "{shift}");
        assert_eq!(skipped, 0);
        let progress = writer.finish().expect("finish");
        assert!((5_900..6_100).contains(&progress.duration_ms), "{}", progress.duration_ms);

        let file = std::fs::read(&one).expect("read back");
        let init = mp4read::parse_init(&file).expect("init");
        let segment = mp4read::demux(&bytes::Bytes::from(file.clone()), &init).expect("demux");
        let video = segment.video.expect("video");
        assert_eq!(video.samples.len(), 180);
        assert!(video.samples.windows(2).all(|pair| pair[1].dts > pair[0].dts));
        // The index a player seeks with covers every fragment, the appended ones included.
        let mut index = FragmentIndex::default();
        let (_, _, mfra_at) = mp4read::boxes(&file).find(|(k, _, _)| k == b"mfra").expect("mfra");
        index.extend(&std::fs::File::open(&one).expect("open"), mfra_at as u64).expect("index");
        assert_eq!(index.complete, mfra_at as u64);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// An excerpt is a whole file of its own, whatever the size of the reads it is made of.
    #[test]
    fn cuts_an_excerpt() {
        let dir = std::env::temp_dir().join(format!("vixion-excerpt-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("source.mp4");
        // Five segments of two seconds.
        let segment = |n: i64| Segment {
            video: Some(track(TrackKind::Video, 90_000, b"avc1", n * 180_000, 3000, 60)),
            audio: Some(track(TrackKind::Audio, 48_000, b"mp4a", n * 96_000, 1000, 96)),
        };
        let first = segment(0);
        let mut writer =
            Writer::create(&path, first.video.as_ref().map(|t| &t.config), first.audio.as_ref().map(|t| &t.config))
                .expect("create");
        for n in 0..5 {
            writer.push(segment(n), false).expect("push");
        }
        writer.finish().expect("finish");

        let source = std::fs::read(&path).expect("source");
        let file = File::open(&path).expect("open");
        // From inside the second segment to inside the fourth.
        let excerpt = Excerpt::new(&file, source.len() as u64, 3000, 6500).expect("excerpt");
        let mut media = Vec::new();
        for (piece, bytes) in source.chunks(7).enumerate() {
            let mut bytes = bytes.to_vec();
            excerpt.retime(piece as u64 * 7, &mut bytes);
            media.extend(bytes);
        }
        let range = usize::try_from(excerpt.media.start).unwrap()..usize::try_from(excerpt.media.end).unwrap();
        let cut = [&excerpt.head[..], &media[range], &excerpt.tail].concat();
        std::fs::write(&path, &cut).expect("write");

        let init = mp4read::parse_init(&cut).expect("init");
        let demuxed = mp4read::demux(&bytes::Bytes::from(cut.clone()), &init).expect("demux");
        let (video, audio) = (demuxed.video.expect("video"), demuxed.audio.expect("audio"));
        assert_eq!((video.samples.len(), video.samples[0].dts), (180, 0));
        assert_eq!((audio.samples.len(), audio.samples[0].dts), (288, 0));
        let index =
            read_playback_index(&File::open(&path).expect("open"), cut.len() as u64, None, None).expect("index");
        assert_eq!(index.duration_ms, 6000);
        assert_eq!(index.fragments.iter().map(|fragment| fragment.0).collect::<Vec<_>>(), [0, 2000, 4000]);
        assert!(Excerpt::new(&file, source.len() as u64, 0, 0).is_err());
        std::fs::remove_dir_all(&dir).expect("clean up");
    }

    #[test]
    fn reads_playback_index_and_extracts_keyframe() {
        let dir = std::env::temp_dir().join(format!("vixion-index-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("stream.mp4");
        let mut writer = create(&path, &segment(0, 0));
        writer.push(segment(0, 0), false).expect("seg 0");
        writer.push(segment(180_000, 96_256), false).expect("seg 1");
        writer.finish().expect("finish");

        let file = File::open(&path).expect("open");
        let length = file.metadata().expect("meta").len();
        let index = read_playback_index(&file, length, None, None).expect("index");
        assert!(index.init_end > 0);
        assert!((3_900..=4_100).contains(&index.duration_ms));
        assert_eq!(index.fragments.len(), 2);
        assert!(index.mime.starts_with("video/mp4"));

        // Recording again after a stop: the length written then is not the length now.
        let mfra = read_mfra(&file, length).expect("read mfra").expect("mfra");
        let body = [&[0u8; 8], mfra.1.as_slice()].concat();
        let live = read_playback_index(&file, length, Some(&body), Some(index.fragments[0].1 + index.fragments[0].2))
            .expect("live index");
        assert_eq!(live.fragments.len(), 1);
        assert_eq!(live.duration_ms, live.fragments[0].0 + 2000);

        // Extract just the first keyframe of the second fragment and verify it demuxes as 1 sync sample.
        let (_, offset, frag_len) = index.fragments[1];
        let keyframe = extract_keyframe_fragment(&file, length, offset).expect("keyframe");
        assert!(keyframe.len() < frag_len as usize);
        let raw = std::fs::read(&path).expect("read");
        let init = mp4read::parse_init(&raw[..index.init_end as usize]).expect("init");
        let demuxed = mp4read::demux(&bytes::Bytes::from(keyframe), &init).expect("demux keyframe");
        let video = demuxed.video.expect("video");
        assert_eq!(video.samples.len(), 1);
        assert!(video.samples[0].keyframe);
        assert_eq!(video.samples[0].dts, 0);
        std::fs::remove_dir_all(&dir).ok();
    }

    fn boxes_contain(data: &[u8], kind: &[u8; 4]) -> bool {
        mp4read::boxes(data).any(|(found, _, _)| &found == kind)
    }
}
