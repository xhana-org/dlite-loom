//! `.shmc` (Shana mesh cache) container unpacker -> raw `SMSH` meshbin v4/v5 bytes.

const MAGIC: [u8; 8] = [0x53, 0x48, 0x4d, 0x43, 0x91, 0x2d, 0xa7, 0x6e];
const VERSION: u32 = 1;
const HEADER_BYTES: usize = 32;
const MAX_MESHBIN_BYTES: usize = 64 * 1024 * 1024;
const CHECK_OFFSET: u64 = 0x9e37_79b9_7f4a_7c15;
const CHECK_MUL: u64 = 0xd6e8_feb8_6659_fd93;

/// Unpacks an `.shmc` container into raw `SMSH` meshbin bytes.
/// If `bytes` already begins with `SMSH`, returns it as-is.
pub fn unpack_mesh(bytes: &[u8]) -> Option<Vec<u8>> {
    if bytes.len() >= 40 && &bytes[..4] == b"SMSH" {
        return Some(bytes.to_vec());
    }
    unpack(bytes)
}

pub fn unpack(container: &[u8]) -> Option<Vec<u8>> {
    if container.len() < HEADER_BYTES
        || container[..8] != MAGIC
        || read_u32(container, 8)? != VERSION
        || read_u32(container, 12)? != 0x4d45_5348
    {
        return None;
    }
    let decoded_len = usize::try_from(read_u64(container, 16)?).ok()?;
    if decoded_len == 0 || decoded_len > MAX_MESHBIN_BYTES {
        return None;
    }
    let words = decoded_len.checked_add(3)? / 4;
    let expected_len = HEADER_BYTES.checked_add(words.checked_mul(4)?)?;
    if container.len() != expected_len {
        return None;
    }
    let expected_checksum = read_u64(container, 24)?;
    let seed = stream_seed(decoded_len, expected_checksum);
    let mut decoded = vec![0u8; decoded_len];
    let mut stream = seed;
    for block in 0..words.div_ceil(16) {
        let start = block * 16;
        let count = (words - start).min(16);
        let lane_offset = ((seed.rotate_right((block & 63) as u32) as usize) & 15) % count;
        for lane in 0..count {
            let word_index = start + lane;
            let stored_lane = permuted_lane(lane, count, lane_offset);
            let encoded = read_u32(container, HEADER_BYTES + (start + stored_lane) * 4)?;
            write_clipped_word(
                &mut decoded,
                word_index * 4,
                decode_word(encoded, next_mask(&mut stream)),
            );
        }
    }
    (checksum(&decoded) == expected_checksum).then_some(decoded)
}

fn stream_seed(len: usize, checksum: u64) -> u64 {
    avalanche(checksum ^ (len as u64).wrapping_mul(0xa076_1d64_78bd_642f))
}

fn permuted_lane(lane: usize, count: usize, offset: usize) -> usize {
    let stride = if count == 16 { 5 } else { 1 };
    (lane * stride + offset) % count
}

fn next_mask(state: &mut u64) -> u32 {
    let mut value = *state;
    value ^= value >> 12;
    value ^= value << 25;
    value ^= value >> 27;
    *state = value;
    (value ^ value.rotate_left(23)) as u32
}

fn decode_word(encoded: u32, mask: u32) -> u32 {
    let rotation = ((mask >> 27) & 31).max(1);
    (encoded ^ mask.rotate_right(11))
        .rotate_right(rotation)
        .wrapping_sub(mask)
}

fn avalanche(mut value: u64) -> u64 {
    value = (value ^ (value >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    value = (value ^ (value >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    value ^ (value >> 31)
}

fn checksum(bytes: &[u8]) -> u64 {
    let mut hash = CHECK_OFFSET ^ bytes.len() as u64;
    for (index, chunk) in bytes.chunks(8).enumerate() {
        let mut padded = [0u8; 8];
        padded[..chunk.len()].copy_from_slice(chunk);
        let word = u64::from_le_bytes(padded);
        hash ^= word.wrapping_add((index as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15));
        hash = hash.rotate_left(27).wrapping_mul(CHECK_MUL);
    }
    avalanche(hash)
}

fn write_clipped_word(bytes: &mut [u8], at: usize, value: u32) {
    let Some(tail) = bytes.get_mut(at..bytes.len().min(at.saturating_add(4))) else {
        return;
    };
    tail.copy_from_slice(&value.to_le_bytes()[..tail.len()]);
}

fn read_u32(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn read_u64(bytes: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_le_bytes(bytes.get(at..at + 8)?.try_into().ok()?))
}
