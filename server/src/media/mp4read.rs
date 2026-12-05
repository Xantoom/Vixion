//! Fragmented MP4 demuxing, for Twitch's HEVC and AV1 segments.
//!
//! The init segment gives each track's sample entry, copied as is into the recording, so any
//! codec Twitch adds later records without code changes. Media segments are `moof` + `mdat`
//! pairs; their samples are read from the `trun` tables.

use bytes::Bytes;

use super::{MediaError, Sample, Segment, TrackConfig, TrackData, TrackKind, err};

/// Iterates over the boxes in `data`: (type, body, offset of the box in `data`).
pub struct Boxes<'a> {
    data: &'a [u8],
    position: usize,
}

pub fn boxes(data: &[u8]) -> Boxes<'_> {
    Boxes { data, position: 0 }
}

impl<'a> Iterator for Boxes<'a> {
    type Item = ([u8; 4], &'a [u8], usize);

    fn next(&mut self) -> Option<Self::Item> {
        let start = self.position;
        let header = self.data.get(start..start + 8)?;
        let mut size = u64::from(u32::from_be_bytes([header[0], header[1], header[2], header[3]]));
        let kind = [header[4], header[5], header[6], header[7]];
        let mut body_start = start + 8;
        if size == 1 {
            let large = self.data.get(start + 8..start + 16)?;
            size = u64::from_be_bytes(large.try_into().ok()?);
            body_start += 8;
        } else if size == 0 {
            size = (self.data.len() - start) as u64;
        }
        let end = start.checked_add(usize::try_from(size).ok()?)?;
        if size < 8 || body_start > end || end > self.data.len() {
            return None;
        }
        self.position = end;
        Some((kind, &self.data[body_start..end], start))
    }
}

fn child<'a>(data: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(data).find(|(found, _, _)| found == kind).map(|(_, body, _)| body)
}

pub(crate) fn be_u32(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

pub(crate) fn be_u64(data: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_be_bytes(data.get(at..at + 8)?.try_into().ok()?))
}

fn be_u16(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(data.get(at..at + 2)?.try_into().ok()?))
}

/// A track of the init segment, with the defaults its fragments may rely on.
#[derive(Debug, Clone)]
pub struct InitTrack {
    pub id: u32,
    pub config: TrackConfig,
    default_duration: u32,
    default_size: u32,
    default_flags: u32,
}

#[derive(Debug, Clone, Default)]
pub struct Init {
    pub tracks: Vec<InitTrack>,
}

impl Init {
    /// RFC 6381 MIME type for `MediaSource.isTypeSupported` / `addSourceBuffer`.
    pub fn mse_mime(&self) -> String {
        let has_video = self.tracks.iter().any(|t| t.config.kind == TrackKind::Video);
        let container = if has_video { "video/mp4" } else { "audio/mp4" };
        let codecs: Vec<String> = self.tracks.iter().filter_map(InitTrack::rfc6381_codec).collect();
        if codecs.is_empty() { container.to_owned() } else { format!("{container}; codecs=\"{}\"", codecs.join(", ")) }
    }
}

impl InitTrack {
    /// RFC 6381 codec string parsed from this track's sample entry (`avcC`, `hvcC`, `av1C`, `mp4a`).
    pub fn rfc6381_codec(&self) -> Option<String> {
        let entry = &self.config.sample_entry;
        let kind: [u8; 4] = entry.get(4..8)?.try_into().ok()?;
        match self.config.kind {
            TrackKind::Video => {
                // VisualSampleEntry: 8-byte box header + 78 bytes of fixed fields before child boxes.
                let children = entry.get(86..)?;
                match &kind {
                    b"avc1" | b"avc3" => {
                        let avcc = child(children, b"avcC")?;
                        let (profile, compat, level) = (*avcc.get(1)?, *avcc.get(2)?, *avcc.get(3)?);
                        let tag = std::str::from_utf8(&kind).ok()?;
                        Some(format!("{tag}.{profile:02x}{compat:02x}{level:02x}"))
                    }
                    b"hvc1" | b"hev1" => {
                        let hvcc = child(children, b"hvcC")?;
                        if hvcc.len() < 13 {
                            return None;
                        }
                        let b1 = hvcc[1];
                        let space = match (b1 >> 6) & 0x03 {
                            1 => "A",
                            2 => "B",
                            3 => "C",
                            _ => "",
                        };
                        let tier = if (b1 >> 5) & 0x01 != 0 { 'H' } else { 'L' };
                        let profile = b1 & 0x1F;
                        let compat = u32::from_be_bytes([hvcc[2], hvcc[3], hvcc[4], hvcc[5]]).reverse_bits();
                        let level = hvcc[12];
                        let mut constraints = &hvcc[6..12];
                        while constraints.last() == Some(&0) {
                            constraints = &constraints[..constraints.len() - 1];
                        }
                        let tag = std::str::from_utf8(&kind).ok()?;
                        let mut out = format!("{tag}.{space}{profile}.{compat:X}.{tier}{level}");
                        for byte in constraints {
                            use std::fmt::Write as _;
                            let _ = write!(out, ".{byte:02X}");
                        }
                        Some(out)
                    }
                    b"av01" => {
                        let av1c = child(children, b"av1C")?;
                        if av1c.len() < 3 {
                            return None;
                        }
                        let profile = (av1c[1] >> 5) & 0x07;
                        let level = av1c[1] & 0x1F;
                        let tier = if av1c[2] & 0x80 != 0 { 'H' } else { 'M' };
                        let high = av1c[2] & 0x40 != 0;
                        let twelve = av1c[2] & 0x20 != 0;
                        let depth = if high { if twelve { 12 } else { 10 } } else { 8 };
                        Some(format!("av01.{profile}.{level:02}{tier}.{depth:02}"))
                    }
                    _ => None,
                }
            }
            TrackKind::Audio => match &kind {
                b"mp4a" => Some("mp4a.40.2".to_owned()),
                b"Opus" => Some("opus".to_owned()),
                b"ac-3" => Some("ac-3".to_owned()),
                b"ec-3" => Some("ec-3".to_owned()),
                _ => None,
            },
        }
    }
}

fn codec_of(entry_type: &[u8; 4]) -> &'static str {
    match entry_type {
        b"avc1" | b"avc3" => "h264",
        b"hvc1" | b"hev1" => "hevc",
        b"av01" => "av1",
        b"mp4a" => "aac",
        b"Opus" => "opus",
        b"ac-3" => "ac3",
        b"ec-3" => "eac3",
        _ => "unknown",
    }
}

pub fn parse_init(data: &[u8]) -> Result<Init, MediaError> {
    let Some(moov) = child(data, b"moov") else { return err("init segment without moov") };
    let mut tracks = Vec::new();
    for (kind, trak, _) in boxes(moov) {
        if &kind != b"trak" {
            continue;
        }
        let Some(track) = parse_trak(trak) else { continue };
        tracks.push(track);
    }
    if let Some(mvex) = child(moov, b"mvex") {
        for (kind, trex, _) in boxes(mvex) {
            if &kind != b"trex" {
                continue;
            }
            let id = be_u32(trex, 4).unwrap_or(0);
            if let Some(track) = tracks.iter_mut().find(|track| track.id == id) {
                track.default_duration = be_u32(trex, 12).unwrap_or(0);
                track.default_size = be_u32(trex, 16).unwrap_or(0);
                track.default_flags = be_u32(trex, 20).unwrap_or(0);
            }
        }
    }
    if tracks.is_empty() {
        return err("init segment without audio or video track");
    }
    Ok(Init { tracks })
}

fn parse_trak(trak: &[u8]) -> Option<InitTrack> {
    let tkhd = child(trak, b"tkhd")?;
    let id = if tkhd.first() == Some(&1) { be_u32(tkhd, 20)? } else { be_u32(tkhd, 12)? };
    let mdia = child(trak, b"mdia")?;
    let mdhd = child(mdia, b"mdhd")?;
    let timescale = if mdhd.first() == Some(&1) { be_u32(mdhd, 20)? } else { be_u32(mdhd, 12)? };
    let handler = child(mdia, b"hdlr")?.get(8..12)?;
    let kind = match handler {
        b"vide" => TrackKind::Video,
        b"soun" => TrackKind::Audio,
        _ => return None,
    };
    let stsd = child(child(child(mdia, b"minf")?, b"stbl")?, b"stsd")?;
    // stsd: version and flags, entry count, then the entries; the first one is used.
    let entries = stsd.get(8..)?;
    let (entry_type, _, _) = boxes(entries).next()?;
    let entry_size = usize::try_from(be_u32(entries, 0)?).ok()?;
    let mut sample_entry = entries.get(..entry_size)?.to_vec();
    prefer_hvc1(&mut sample_entry);
    let mut config = TrackConfig {
        kind,
        timescale,
        codec: codec_of(&entry_type),
        width: 0,
        height: 0,
        sample_rate: 0,
        channels: 0,
        sample_entry,
    };
    match kind {
        TrackKind::Video => {
            config.width = u32::from(be_u16(&config.sample_entry, 32)?);
            config.height = u32::from(be_u16(&config.sample_entry, 34)?);
        }
        TrackKind::Audio => {
            config.channels = be_u16(&config.sample_entry, 24)?;
            config.sample_rate = be_u32(&config.sample_entry, 32)? >> 16;
        }
    }
    Some(InitTrack { id, config, default_duration: 0, default_size: 0, default_flags: 0 })
}

/// Relabels an `hev1` entry as `hvc1` when its `hvcC` carries the VPS, SPS and PPS.
///
/// Twitch sends `hev1`, which Apple's players refuse. `hvc1` only promises that the parameter
/// sets are in the sample entry; copies repeated in the stream are allowed and harmless.
fn prefer_hvc1(entry: &mut [u8]) {
    // A visual sample entry: 8-byte header, 78 bytes of fields, then child boxes.
    if entry.get(4..8) != Some(b"hev1".as_slice()) {
        return;
    }
    let Some(hvcc) = entry.get(86..).and_then(|children| child(children, b"hvcC")) else { return };
    let mut found = [false; 3];
    let Some(&arrays) = hvcc.get(22) else { return };
    let mut at = 23;
    for _ in 0..arrays {
        let (Some(&kind), Some(count)) = (hvcc.get(at), be_u16(hvcc, at + 1)) else { return };
        if let Some(slot) = (kind & 0x3F).checked_sub(32).and_then(|index| found.get_mut(usize::from(index))) {
            *slot = count > 0;
        }
        at += 3;
        for _ in 0..count {
            let Some(length) = be_u16(hvcc, at) else { return };
            at += 2 + usize::from(length);
        }
    }
    if found.iter().all(|&present| present) {
        entry[4..8].copy_from_slice(b"hvc1");
    }
}

const SAMPLE_NON_SYNC: u32 = 0x0001_0000;

/// Demuxes a media segment (one or more `moof` + `mdat`) with the tracks of its init segment.
///
/// Samples share `data`'s memory rather than copy it.
pub fn demux(data: &Bytes, init: &Init) -> Result<Segment, MediaError> {
    let mut segment = Segment::default();
    for (kind, moof, moof_offset) in boxes(data) {
        if &kind != b"moof" {
            continue;
        }
        for (kind, traf, _) in boxes(moof) {
            if &kind != b"traf" {
                continue;
            }
            read_traf(data, moof_offset, traf, init, &mut segment)?;
        }
    }
    Ok(segment)
}

fn read_traf(
    data: &Bytes,
    moof_offset: usize,
    traf: &[u8],
    init: &Init,
    segment: &mut Segment,
) -> Result<(), MediaError> {
    let Some(tfhd) = child(traf, b"tfhd") else { return err("traf without tfhd") };
    let flags = be_u32(tfhd, 0).unwrap_or(0) & 0x00FF_FFFF;
    let id = be_u32(tfhd, 4).unwrap_or(0);
    let Some(track) = init.tracks.iter().find(|track| track.id == id) else { return Ok(()) };
    let mut at = 8;
    let mut base = moof_offset as u64;
    if flags & 0x1 != 0 {
        base = be_u64(tfhd, at).unwrap_or(base);
        at += 8;
    }
    if flags & 0x2 != 0 {
        at += 4;
    }
    let mut default_duration = track.default_duration;
    let mut default_size = track.default_size;
    let mut default_flags = track.default_flags;
    if flags & 0x8 != 0 {
        default_duration = be_u32(tfhd, at).unwrap_or(default_duration);
        at += 4;
    }
    if flags & 0x10 != 0 {
        default_size = be_u32(tfhd, at).unwrap_or(default_size);
        at += 4;
    }
    if flags & 0x20 != 0 {
        default_flags = be_u32(tfhd, at).unwrap_or(default_flags);
    }

    let mut dts = child(traf, b"tfdt")
        .and_then(|tfdt| if tfdt.first() == Some(&1) { be_u64(tfdt, 4) } else { be_u32(tfdt, 4).map(u64::from) })
        .map_or(0, |time| i64::try_from(time).unwrap_or(0));

    let target = match track.config.kind {
        TrackKind::Video => &mut segment.video,
        TrackKind::Audio => &mut segment.audio,
    };
    let track_data = target.get_or_insert_with(|| TrackData { config: track.config.clone(), samples: Vec::new() });

    // A trun without a data offset follows on from the one before it.
    let mut next_offset = base;
    for (kind, trun, _) in boxes(traf) {
        if &kind != b"trun" {
            continue;
        }
        let Some(&version) = trun.first() else { continue };
        let run_flags = be_u32(trun, 0).unwrap_or(0) & 0x00FF_FFFF;
        let count = be_u32(trun, 4).unwrap_or(0);
        if usize::try_from(count).map_or(true, |count| count > data.len()) {
            return err("trun sample count larger than the segment");
        }
        // Every field a sample entry carries, and every sample's bytes, must be there: a damaged
        // table can't declare more samples than the segment holds, which would fill memory.
        let entry = [0x100, 0x200, 0x400, 0x800].iter().filter(|&&field| run_flags & field != 0).count() * 4;
        let header = 8 + [0x1, 0x4].iter().filter(|&&field| run_flags & field != 0).count() * 4;
        let count_usize = usize::try_from(count).unwrap_or(usize::MAX);
        if count_usize.saturating_mul(entry).saturating_add(header) > trun.len() {
            return err("trun shorter than its samples");
        }
        if run_flags & 0x200 == 0 && count_usize.saturating_mul(default_size as usize) > data.len() {
            return err("trun samples larger than the segment");
        }
        let mut at = 8;
        let mut offset = next_offset;
        if run_flags & 0x1 != 0 {
            let relative = i64::from(be_u32(trun, at).unwrap_or(0).cast_signed());
            offset = base.wrapping_add_signed(relative);
            at += 4;
        }
        let mut first_flags = None;
        if run_flags & 0x4 != 0 {
            first_flags = be_u32(trun, at);
            at += 4;
        }
        for index in 0..count {
            let mut read = |present: u32| -> Option<u32> {
                if run_flags & present == 0 {
                    return None;
                }
                let value = be_u32(trun, at);
                at += 4;
                value
            };
            let duration = read(0x100).unwrap_or(default_duration);
            let size = read(0x200).unwrap_or(default_size);
            let sample_flags = read(0x400).or(if index == 0 { first_flags } else { None }).unwrap_or(default_flags);
            let cts_offset = read(0x800)
                .map_or(0, |raw| if version == 0 { i32::try_from(raw).unwrap_or(0) } else { raw.cast_signed() });

            let start = usize::try_from(offset).unwrap_or(usize::MAX);
            let end = start.saturating_add(size as usize);
            if end > data.len() {
                return err("sample outside the segment");
            }
            // An empty sample has nothing to play: only its duration counts.
            if size == 0 {
                dts = dts.saturating_add(i64::from(duration));
                continue;
            }
            track_data.samples.push(Sample {
                dts,
                cts_offset,
                duration,
                keyframe: track.config.kind == TrackKind::Audio || sample_flags & SAMPLE_NON_SYNC == 0,
                data: data.slice(start..end),
            });
            dts = dts.saturating_add(i64::from(duration));
            offset = offset.saturating_add(u64::from(size));
        }
        next_offset = offset;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn malformed_boxes_end_the_walk_without_panicking() {
        // A 64-bit size smaller than its own header.
        let data = [0, 0, 0, 1, b'm', b'o', b'o', b'f', 0, 0, 0, 0, 0, 0, 0, 9, 0];
        assert_eq!(boxes(&data).count(), 0);
    }

    #[test]
    fn empty_boxes_are_refused_without_panicking() {
        // A trak whose tkhd has no body at all.
        let trak = crate::media::mp4_box(b"trak", &crate::media::mp4_box(b"tkhd", &[]));
        assert!(parse_trak(&trak[8..]).is_none());
        // A traf with an empty tfdt and an empty trun.
        let mut traf = crate::media::full_box(b"tfhd", 0, 0, &1u32.to_be_bytes());
        traf.extend_from_slice(&crate::media::mp4_box(b"tfdt", &[]));
        traf.extend_from_slice(&crate::media::mp4_box(b"trun", &[]));
        let moof = crate::media::mp4_box(b"moof", &crate::media::mp4_box(b"traf", &traf));
        assert!(demux(&Bytes::from(moof), &init_with_track(1)).is_ok());
    }

    #[test]
    fn a_huge_sample_count_is_refused() {
        let mut traf = crate::media::full_box(b"tfhd", 0, 0, &1u32.to_be_bytes());
        traf.extend_from_slice(&crate::media::full_box(b"trun", 0, 0, &u32::MAX.to_be_bytes()));
        let moof = crate::media::mp4_box(b"moof", &crate::media::mp4_box(b"traf", &traf));
        assert!(demux(&Bytes::from(moof), &init_with_track(1)).is_err());
    }

    #[test]
    fn a_trun_without_offset_follows_the_one_before() {
        use crate::media::{full_box, mp4_box};
        let traf_for = |first_offset: u32| {
            let mut traf = full_box(b"tfhd", 0, 0, &1u32.to_be_bytes());
            // Data offset and one size of 1 byte, then a run with only its size.
            let mut first = 1u32.to_be_bytes().to_vec();
            first.extend_from_slice(&first_offset.to_be_bytes());
            first.extend_from_slice(&1u32.to_be_bytes());
            traf.extend_from_slice(&full_box(b"trun", 0, 0x201, &first));
            let mut second = 1u32.to_be_bytes().to_vec();
            second.extend_from_slice(&1u32.to_be_bytes());
            traf.extend_from_slice(&full_box(b"trun", 0, 0x200, &second));
            mp4_box(b"moof", &mp4_box(b"traf", &traf))
        };
        let length = traf_for(0).len();
        let mut data = traf_for(u32::try_from(length + 8).expect("small"));
        data.extend_from_slice(&mp4_box(b"mdat", &[170, 187]));
        let segment = demux(&Bytes::from(data), &init_with_track(1)).expect("demux");
        let samples = segment.video.expect("video").samples;
        let bytes: Vec<&[u8]> = samples.iter().map(|sample| &sample.data[..]).collect();
        assert_eq!(bytes, [&[170u8][..], &[187u8][..]]);
    }

    #[test]
    fn a_count_larger_than_its_table_is_refused() {
        // 100 000 samples announced, sizes to be read from a table that isn't there.
        let mut traf = crate::media::full_box(b"tfhd", 0, 0, &1u32.to_be_bytes());
        traf.extend_from_slice(&crate::media::full_box(b"trun", 0, 0x200, &100_000u32.to_be_bytes()));
        let mut moof = crate::media::mp4_box(b"moof", &crate::media::mp4_box(b"traf", &traf));
        moof.resize(200_000, 0);
        assert!(demux(&Bytes::from(moof), &init_with_track(1)).is_err());
    }

    fn init_with_track(id: u32) -> Init {
        let config = TrackConfig {
            kind: TrackKind::Video,
            timescale: 90_000,
            sample_entry: Vec::new(),
            codec: "test",
            width: 0,
            height: 0,
            sample_rate: 0,
            channels: 0,
        };
        Init { tracks: vec![InitTrack { id, config, default_duration: 0, default_size: 0, default_flags: 0 }] }
    }

    fn hev1_entry(nal_types: &[u8]) -> Vec<u8> {
        let mut hvcc = vec![0u8; 22];
        hvcc.push(u8::try_from(nal_types.len()).expect("few arrays"));
        for &kind in nal_types {
            hvcc.extend_from_slice(&[0x80 | kind, 0, 1, 0, 2, 0x40, 0x01]);
        }
        let hvcc_box = crate::media::mp4_box(b"hvcC", &hvcc);
        let mut body = vec![0u8; 78];
        body.extend_from_slice(&hvcc_box);
        crate::media::mp4_box(b"hev1", &body)
    }

    #[test]
    fn relabels_hev1_with_parameter_sets_as_hvc1() {
        let mut complete = hev1_entry(&[32, 33, 34]);
        prefer_hvc1(&mut complete);
        assert_eq!(&complete[4..8], b"hvc1");

        let mut missing_vps = hev1_entry(&[33, 34]);
        prefer_hvc1(&mut missing_vps);
        assert_eq!(&missing_vps[4..8], b"hev1");
    }

    #[test]
    fn formats_rfc6381_codecs() {
        let make_video = |tag: &[u8; 4], cfg_tag: &[u8; 4], cfg_body: &[u8]| {
            let mut body = vec![0u8; 78];
            body.extend_from_slice(&crate::media::mp4_box(cfg_tag, cfg_body));
            InitTrack {
                id: 1,
                config: TrackConfig {
                    kind: TrackKind::Video,
                    timescale: 90_000,
                    codec: "test",
                    width: 1920,
                    height: 1080,
                    sample_rate: 0,
                    channels: 0,
                    sample_entry: crate::media::mp4_box(tag, &body),
                },
                default_duration: 0,
                default_size: 0,
                default_flags: 0,
            }
        };
        let avc = make_video(b"avc1", b"avcC", &[1, 0x64, 0x00, 0x2A]);
        assert_eq!(avc.rfc6381_codec().as_deref(), Some("avc1.64002a"));

        // HEVC Main profile (1), compat bit 1 (0x60000000 -> reversed 0x6), L123, constraint 0x90.
        let hevc = make_video(b"hvc1", b"hvcC", &[1, 0x01, 0x60, 0, 0, 0, 0x90, 0, 0, 0, 0, 0, 123]);
        assert_eq!(hevc.rfc6381_codec().as_deref(), Some("hvc1.1.6.L123.90"));

        // AV1 Main profile (0), level 8, Main tier, 8-bit.
        let av1 = make_video(b"av01", b"av1C", &[0x81, 0x08, 0x0C, 0x00]);
        assert_eq!(av1.rfc6381_codec().as_deref(), Some("av01.0.08M.08"));
    }
}
