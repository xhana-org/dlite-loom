//! 3D model (.stl, .obj, .fbx, .glb, .gltf) -> `SMSH` meshbin v4/v5 encoder.

use std::collections::{BTreeMap, HashMap};
use std::io::Write;
use std::path::Path;

const MAX_TRIANGLES: usize = 5_000_000;
const DEFAULT_GLOSS: u8 = 115;
const DEFAULT_RGBA: [u8; 4] = [204, 204, 209, DEFAULT_GLOSS];
const FLAG_HAS_NORMALS: u32 = 1;
const IDENTITY_TRANSFORM: [f32; 16] = [
    1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0,
];

struct Submesh {
    object: u32,
    rgba: [u8; 4],
    positions: Vec<f32>,
    normals: Vec<f32>,
    indices: Vec<u32>,
    wire_indices: Vec<u32>,
}

pub fn load_mesh_bin(path: &Path, ext: &str) -> Result<Vec<u8>, String> {
    let path_str = path.to_str().ok_or("model: invalid path")?;
    let (submeshes, z_up) = match ext {
        "stl" => (load_stl(path)?, true),
        "obj" => (load_obj(path)?, false),
        "fbx" => (load_fbx(path_str)?, false),
        "glb" | "gltf" => (load_gltf(path)?, false),
        _ => return Err("model: unsupported format".into()),
    };
    let triangles: usize = submeshes.iter().map(|s| s.indices.len() / 3).sum();
    if triangles > MAX_TRIANGLES {
        return Err("model: too large for preview".into());
    }
    encode(&submeshes, z_up)
}

fn load_stl(path: &Path) -> Result<Vec<Submesh>, String> {
    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mesh = stl_io::read_stl(&mut file).map_err(|_| "model: unreadable file")?;
    if mesh.faces.is_empty() {
        return Err("model: empty mesh".into());
    }
    let mut positions = Vec::with_capacity(mesh.vertices.len() * 3);
    for v in &mesh.vertices {
        positions.extend_from_slice(&[v[0], v[1], v[2]]);
    }
    let mut indices = Vec::with_capacity(mesh.faces.len() * 3);
    for f in &mesh.faces {
        for &i in &f.vertices {
            indices.push(i as u32);
        }
    }
    Ok(vec![Submesh {
        object: 0,
        rgba: DEFAULT_RGBA,
        positions,
        normals: Vec::new(),
        indices,
        wire_indices: Vec::new(),
    }])
}

fn load_obj(path: &Path) -> Result<Vec<Submesh>, String> {
    let options = tobj::LoadOptions {
        triangulate: true,
        single_index: true,
        ignore_points: true,
        ignore_lines: true,
        ..Default::default()
    };
    let (models, materials) = tobj::load_obj(path, &options).map_err(|_| "model: unreadable file")?;
    let materials = materials.unwrap_or_default();
    let mut submeshes = Vec::new();
    let mut objects: HashMap<String, u32> = HashMap::new();
    for model in models {
        let mesh = model.mesh;
        if mesh.indices.is_empty() {
            continue;
        }
        let next = objects.len() as u32;
        let object = *objects.entry(model.name).or_insert(next);
        let rgba = mesh
            .material_id
            .and_then(|id| materials.get(id))
            .map(|m| {
                let [r, g, b] = m.diffuse.unwrap_or([0.8, 0.8, 0.82]);
                let ks = m.specular.map(|[a, b, c]| (a + b + c) / 3.0);
                let gloss = match ks {
                    Some(ks) => to_u8(ks * (m.shininess.unwrap_or(32.0) / 128.0).clamp(0.0, 1.0)),
                    None => DEFAULT_GLOSS,
                };
                [to_u8(r), to_u8(g), to_u8(b), gloss]
            })
            .unwrap_or(DEFAULT_RGBA);
        submeshes.push(Submesh {
            object,
            rgba,
            positions: mesh.positions,
            normals: mesh.normals,
            indices: mesh.indices,
            wire_indices: Vec::new(),
        });
    }
    if submeshes.is_empty() {
        return Err("model: empty mesh".into());
    }
    Ok(submeshes)
}

fn load_fbx(path: &str) -> Result<Vec<Submesh>, String> {
    const FEATURE_ANGLE_COS: f32 = 0.996_194_7;
    struct WireEdge {
        ends: [u32; 2],
        first_normal: [f32; 3],
        faces: u8,
        sharp: bool,
    }
    struct FbxBucket {
        rgba: [u8; 4],
        positions: Vec<f32>,
        normals: Vec<f32>,
        indices: Vec<u32>,
        wire_vertices: HashMap<[u32; 3], u32>,
        wire_edges: HashMap<u64, usize>,
        edge_data: Vec<WireEdge>,
    }
    let opts = ufbx::LoadOpts {
        ignore_animation: true,
        ignore_embedded: true,
        generate_missing_normals: true,
        normalize_normals: true,
        target_axes: ufbx::axes_right_handed_y_up(),
        ..Default::default()
    };
    let scene = ufbx::load_file(path, opts).map_err(|_| "model: unreadable file")?;
    let total: usize = scene
        .nodes
        .iter()
        .filter_map(|n| n.mesh.as_ref().map(|m| m.num_triangles))
        .sum();
    if total > MAX_TRIANGLES {
        return Err("model: too large for preview".into());
    }
    let mut submeshes = Vec::new();
    let mut object = 0u32;
    for node in &scene.nodes {
        let Some(mesh) = &node.mesh else { continue };
        if mesh.num_triangles == 0 {
            continue;
        }
        let mut buckets = BTreeMap::<u32, FbxBucket>::new();
        let m = &node.geometry_to_world;
        let normal_m = ufbx::matrix_for_normals(m);
        let has_normals = mesh.vertex_normal.exists;
        let repaired_normals = fbx_repaired_normals(mesh);
        let mut tri = vec![0u32; mesh.max_face_triangles.max(1) * 3];
        for (fi, face) in mesh.faces.iter().enumerate() {
            let tri_count = ufbx::triangulate_face(&mut tri, mesh, *face);
            let mat_ix = mesh.face_material.get(fi).copied().unwrap_or(0);
            let bucket = buckets.entry(mat_ix).or_insert_with(|| FbxBucket {
                rgba: fbx_material_rgba(mesh, mat_ix),
                positions: Vec::new(),
                normals: Vec::new(),
                indices: Vec::new(),
                wire_vertices: HashMap::new(),
                wire_edges: HashMap::new(),
                edge_data: Vec::new(),
            });
            let face_normal = {
                let source = ufbx::get_weighted_face_normal(&mesh.vertex_position, *face);
                let normal = fbx_transform_dir(&normal_m, source);
                let length = normal.iter().map(|v| v * v).sum::<f32>().sqrt();
                if length > 0.0 && length.is_finite() {
                    normal.map(|v| v / length)
                } else {
                    [0.0; 3]
                }
            };
            let append_corner = |corner: u32, bucket: &mut FbxBucket| {
                let source_vertex = mesh.vertex_position.indices[corner as usize];
                let vertex = (bucket.positions.len() / 3) as u32;
                let p = mesh.vertex_position.values[source_vertex as usize];
                let position = fbx_transform_point(m, p);
                bucket.positions.extend_from_slice(&position);
                if has_normals {
                    let n = repaired_normals
                        .as_ref()
                        .map(|(indices, values)| values[indices[corner as usize] as usize])
                        .unwrap_or(mesh.vertex_normal[corner as usize]);
                    bucket.normals.extend_from_slice(&fbx_transform_dir(&normal_m, n));
                }
                bucket.wire_vertices.entry(position.map(f32::to_bits)).or_insert(vertex);
                vertex
            };
            for &corner in &tri[..tri_count as usize * 3] {
                let vertex = append_corner(corner, bucket);
                bucket.indices.push(vertex);
            }
            for at in 0..face.num_indices {
                let corner_a = face.index_begin + at;
                let corner_b = face.index_begin + (at + 1) % face.num_indices;
                let point_key = |corner: u32| {
                    let source = mesh.vertex_position.indices[corner as usize];
                    fbx_transform_point(m, mesh.vertex_position.values[source as usize]).map(f32::to_bits)
                };
                let key_a = point_key(corner_a);
                let key_b = point_key(corner_b);
                if key_a == key_b {
                    continue;
                }
                let a = bucket.wire_vertices.get(&key_a).copied().unwrap_or_else(|| append_corner(corner_a, bucket));
                let b = bucket.wire_vertices.get(&key_b).copied().unwrap_or_else(|| append_corner(corner_b, bucket));
                let edge = (u64::from(a.min(b)) << 32) | u64::from(a.max(b));
                if let Some(&index) = bucket.wire_edges.get(&edge) {
                    let candidate = &mut bucket.edge_data[index];
                    candidate.faces = candidate.faces.saturating_add(1);
                    let dot = candidate.first_normal.iter().zip(face_normal).map(|(l, r)| l * r).sum::<f32>();
                    candidate.sharp |= dot <= FEATURE_ANGLE_COS || !dot.is_finite();
                } else {
                    bucket.wire_edges.insert(edge, bucket.edge_data.len());
                    bucket.edge_data.push(WireEdge {
                        ends: [a, b],
                        first_normal: face_normal,
                        faces: 1,
                        sharp: false,
                    });
                }
            }
        }
        submeshes.extend(buckets.into_values().map(|bucket| Submesh {
            object,
            rgba: bucket.rgba,
            positions: bucket.positions,
            normals: bucket.normals,
            indices: bucket.indices,
            wire_indices: bucket
                .edge_data
                .into_iter()
                .filter(|edge| edge.faces != 2 || edge.sharp)
                .flat_map(|edge| edge.ends)
                .collect(),
        }));
        object += 1;
    }
    if submeshes.is_empty() {
        return Err("model: empty mesh".into());
    }
    Ok(submeshes)
}

fn fbx_repaired_normals(mesh: &ufbx::Mesh) -> Option<(Vec<u32>, Vec<ufbx::Vec3>)> {
    if !mesh.vertex_normal.exists || mesh.num_indices == 0 {
        return None;
    }
    let source_alignment = fbx_normal_alignment(mesh, |corner| mesh.vertex_normal[corner]);
    if source_alignment >= 0.75 {
        return None;
    }
    let mut topology = vec![ufbx::TopoEdge::default(); mesh.num_indices];
    ufbx::compute_topology(mesh, &mut topology);
    let mut indices = vec![0u32; mesh.num_indices];
    let count = ufbx::generate_normal_mapping(mesh, &topology, &mut indices, true);
    if count == 0 {
        return None;
    }
    let mut values = vec![ufbx::Vec3::default(); count];
    ufbx::compute_normals(mesh, &mesh.vertex_position, &indices, &mut values, Default::default());
    let repaired_alignment = fbx_normal_alignment(mesh, |corner| values[indices[corner] as usize]);
    (source_alignment * 4.0 < repaired_alignment * 3.0).then_some((indices, values))
}

fn fbx_normal_alignment(mesh: &ufbx::Mesh, mut normal_at: impl FnMut(usize) -> ufbx::Vec3) -> f64 {
    let (mut alignment, mut samples) = (0.0, 0usize);
    for face in mesh.faces.iter() {
        let face_normal = ufbx::get_weighted_face_normal(&mesh.vertex_position, *face);
        for corner in face.index_begin as usize..(face.index_begin + face.num_indices) as usize {
            let Some(dot) = fbx_abs_cosine(face_normal, normal_at(corner)) else { continue };
            alignment += dot;
            samples += 1;
        }
    }
    if samples == 0 { 0.0 } else { alignment / samples as f64 }
}

fn fbx_abs_cosine(a: ufbx::Vec3, b: ufbx::Vec3) -> Option<f64> {
    let aa = a.x * a.x + a.y * a.y + a.z * a.z;
    let bb = b.x * b.x + b.y * b.y + b.z * b.z;
    let denom = (aa * bb).sqrt();
    (denom > f64::EPSILON).then(|| ((a.x * b.x + a.y * b.y + a.z * b.z) / denom).abs())
}

fn fbx_material_rgba(mesh: &ufbx::Mesh, mat_ix: u32) -> [u8; 4] {
    let Some(mat) = mesh.materials.get(mat_ix as usize) else { return DEFAULT_RGBA };
    let map = if mat.pbr.base_color.has_value { &mat.pbr.base_color } else { &mat.fbx.diffuse_color };
    if !map.has_value {
        return DEFAULT_RGBA;
    }
    let v = map.value_vec4;
    let gloss = if mat.pbr.roughness.has_value {
        let r = (mat.pbr.roughness.value_vec4.x as f32).clamp(0.0, 1.0);
        (1.0 - r) * (1.0 - r) * 0.5
    } else {
        0.125
    };
    [to_u8(v.x as f32), to_u8(v.y as f32), to_u8(v.z as f32), to_u8(gloss.min(0.45))]
}

fn fbx_transform_point(m: &ufbx::Matrix, v: ufbx::Vec3) -> [f32; 3] {
    let p = ufbx::transform_position(m, v);
    [p.x as f32, p.y as f32, p.z as f32]
}

fn fbx_transform_dir(m: &ufbx::Matrix, v: ufbx::Vec3) -> [f32; 3] {
    let n = ufbx::transform_direction(m, v);
    [n.x as f32, n.y as f32, n.z as f32]
}

fn load_gltf(path: &Path) -> Result<Vec<Submesh>, String> {
    let gltf::Gltf { document, mut blob } = gltf::Gltf::open(path).map_err(|_| "model: unreadable file")?;
    let base = path.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut buffers = Vec::new();
    for buffer in document.buffers() {
        let data = match buffer.source() {
            gltf::buffer::Source::Bin => blob.take().ok_or("model: unreadable file")?,
            gltf::buffer::Source::Uri(uri) => read_gltf_uri(&base, uri)?,
        };
        buffers.push(data);
    }
    let mut submeshes = Vec::new();
    let scene = document.default_scene().or_else(|| document.scenes().next());
    if let Some(scene) = scene {
        for node in scene.nodes() {
            walk_gltf_node(&node, IDENTITY4, &buffers, &mut submeshes, 0);
        }
    }
    if submeshes.is_empty() {
        return Err("model: empty mesh".into());
    }
    Ok(submeshes)
}

fn read_gltf_uri(base: &Path, uri: &str) -> Result<Vec<u8>, String> {
    if let Some(rest) = uri.strip_prefix("data:") {
        use base64::Engine;
        let b64 = rest.split_once(',').map(|(_, d)| d).ok_or("model: unreadable file")?;
        base64::engine::general_purpose::STANDARD
            .decode(b64)
            .map_err(|_| "model: unreadable file".into())
    } else {
        let decoded = percent_encoding::percent_decode_str(uri).decode_utf8_lossy().into_owned();
        std::fs::read(base.join(decoded)).map_err(|_| "model: unreadable file".into())
    }
}

const IDENTITY4: [[f32; 4]; 4] = [
    [1.0, 0.0, 0.0, 0.0],
    [0.0, 1.0, 0.0, 0.0],
    [0.0, 0.0, 1.0, 0.0],
    [0.0, 0.0, 0.0, 1.0],
];

fn walk_gltf_node(
    node: &gltf::Node,
    parent: [[f32; 4]; 4],
    buffers: &[Vec<u8>],
    out: &mut Vec<Submesh>,
    depth: u32,
) {
    if depth > 64 {
        return;
    }
    let m = mat4_mul(parent, node.transform().matrix());
    if let Some(mesh) = node.mesh() {
        for prim in mesh.primitives() {
            if prim.mode() != gltf::mesh::Mode::Triangles {
                continue;
            }
            let reader = prim.reader(|b| buffers.get(b.index()).map(|v| v.as_slice()));
            let Some(pos_iter) = reader.read_positions() else { continue };
            let mut positions = Vec::with_capacity(pos_iter.len() * 3);
            for p in pos_iter {
                positions.extend_from_slice(&mat4_apply_point(&m, p));
            }
            let mut normals = Vec::new();
            if let Some(nrm_iter) = reader.read_normals() {
                normals.reserve(nrm_iter.len() * 3);
                for n in nrm_iter {
                    normals.extend_from_slice(&mat4_apply_dir(&m, n));
                }
            }
            let indices: Vec<u32> = match reader.read_indices() {
                Some(idx) => idx.into_u32().collect(),
                None => (0..(positions.len() / 3) as u32).collect(),
            };
            if indices.is_empty() {
                continue;
            }
            let pbr = prim.material().pbr_metallic_roughness();
            let c = pbr.base_color_factor();
            let r = pbr.roughness_factor().clamp(0.0, 1.0);
            out.push(Submesh {
                object: node.index() as u32,
                rgba: [srgb_u8(c[0]), srgb_u8(c[1]), srgb_u8(c[2]), to_u8((1.0 - r) * (1.0 - r))],
                positions,
                normals,
                indices,
                wire_indices: Vec::new(),
            });
        }
    }
    for child in node.children() {
        walk_gltf_node(&child, m, buffers, out, depth + 1);
    }
}

fn to_u8(c: f32) -> u8 {
    (c.clamp(0.0, 1.0) * 255.0).round() as u8
}

fn srgb_u8(linear: f32) -> u8 {
    to_u8(linear.clamp(0.0, 1.0).powf(1.0 / 2.2))
}

fn mat4_mul(a: [[f32; 4]; 4], b: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut out = [[0.0f32; 4]; 4];
    for (col, b_col) in b.iter().enumerate() {
        for row in 0..4 {
            out[col][row] = (0..4).map(|k| a[k][row] * b_col[k]).sum();
        }
    }
    out
}

fn mat4_apply_point(m: &[[f32; 4]; 4], p: [f32; 3]) -> [f32; 3] {
    let mut out = [0.0f32; 3];
    for (row, o) in out.iter_mut().enumerate() {
        *o = m[0][row] * p[0] + m[1][row] * p[1] + m[2][row] * p[2] + m[3][row];
    }
    out
}

fn mat4_apply_dir(m: &[[f32; 4]; 4], p: [f32; 3]) -> [f32; 3] {
    let mut out = [0.0f32; 3];
    for (row, o) in out.iter_mut().enumerate() {
        *o = m[0][row] * p[0] + m[1][row] * p[1] + m[2][row] * p[2];
    }
    out
}

fn encode(submeshes: &[Submesh], z_up: bool) -> Result<Vec<u8>, String> {
    let (mut min, mut max) = ([f32::MAX; 3], [f32::MIN; 3]);
    let mut any_finite = false;
    for s in submeshes {
        for p in s.positions.chunks_exact(3) {
            if p.iter().all(|v| v.is_finite()) {
                any_finite = true;
                for a in 0..3 {
                    min[a] = min[a].min(p[a]);
                    max[a] = max[a].max(p[a]);
                }
            }
        }
    }
    if !any_finite {
        return Err("model: empty mesh".into());
    }
    let total: usize = submeshes
        .iter()
        .map(|s| s.positions.len() + s.normals.len() + s.indices.len() + s.wire_indices.len() + 16)
        .sum();
    let has_wire = submeshes.iter().any(|s| !s.wire_indices.is_empty());
    let mut out = Vec::with_capacity(40 + submeshes.len() * if has_wire { 32 } else { 28 } + total * 4);
    let w = &mut out;
    put_u32(w, 0x4853_4D53);
    put_u32(w, if has_wire { 5 } else { 4 });
    for v in min.iter().chain(max.iter()) {
        w.write_all(&v.to_le_bytes()).unwrap();
    }
    w.write_all(&[u8::from(z_up), 0, 0, 0]).unwrap();
    put_u32(w, submeshes.len() as u32);
    for s in submeshes {
        let has_normals = !s.normals.is_empty();
        w.write_all(&s.rgba).unwrap();
        w.write_all(&[255, 0, 0, 0]).unwrap();
        put_u32(w, if has_normals { FLAG_HAS_NORMALS } else { 0 });
        put_u32(w, (s.positions.len() / 3) as u32);
        put_u32(w, s.indices.len() as u32);
        put_u32(w, 1);
        put_u32(w, s.object);
        if has_wire {
            put_u32(w, s.wire_indices.len() as u32);
        }
        w.extend_from_slice(bytemuck::cast_slice(&s.positions));
        if has_normals {
            w.extend_from_slice(bytemuck::cast_slice(&s.normals));
        }
        w.extend_from_slice(bytemuck::cast_slice(&s.indices));
        if has_wire {
            w.extend_from_slice(bytemuck::cast_slice(&s.wire_indices));
        }
        w.extend_from_slice(bytemuck::cast_slice(&IDENTITY_TRANSFORM));
    }
    Ok(out)
}

fn put_u32(w: &mut Vec<u8>, v: u32) {
    w.extend_from_slice(&v.to_le_bytes());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_obj_into_valid_smsh_meshbin() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tri.obj");
        std::fs::write(&path, "v 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nf 1//1 2//1 3//1\n").unwrap();
        let bin = load_mesh_bin(&path, "obj").unwrap();
        assert_eq!(&bin[..4], b"SMSH");
        assert_eq!(u32::from_le_bytes(bin[4..8].try_into().unwrap()), 4);
    }
}
