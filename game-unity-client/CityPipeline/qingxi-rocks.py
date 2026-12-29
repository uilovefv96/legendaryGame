"""清溪独立轻网格：沿用 CityKit 米制 Y-up 分材质数据格式。"""
from pathlib import Path
import os, struct, bpy, bmesh

out = Path(__file__).resolve().parents[1]/'Assets/WuxiaGame/Art/Local/Qingxi'
out.mkdir(exist_ok=True, parents=True)
root = Path(os.environ['LEGENDARY_ASSETS_ROOT'])/'environments/polyhaven/models'
for key in ('boulder_01','rock_07','coast_rocks_01','coast_rocks_02','moss_01','dry_branches_medium_01','fern_02'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/key/(key+'_1k.gltf')),merge_vertices=True)
    obj = max((o for o in bpy.context.scene.objects if o.type=='MESH'),key=lambda o: len(o.data.polygons))
    weld=bmesh.new()
    weld.from_mesh(obj.data)
    bmesh.ops.remove_doubles(weld,verts=list(weld.verts),dist=.001)
    weld.to_mesh(obj.data)
    weld.free()
    obj.data.update()
    limit = 120 if key=='fern_02' else 790
    obj.modifiers.new('轻网格','DECIMATE').ratio=min(1,limit/max(1,len(obj.data.polygons)))
    ev=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh=ev.to_mesh()
    mesh.calc_loop_triangles()
    points=[ev.matrix_world @ v.co for v in mesh.vertices]
    ids=[i for tri in mesh.loop_triangles for i in reversed(tri.vertices)]
    assert 0<len(ids)<=2700,(key,len(ids)//3)
    mat=b'bark' if 'branches' in key else b'leaf' if 'fern' in key else b'rock'
    data=struct.pack('<i',1)+mat+b'\0'+struct.pack('<ii',len(points),len(ids))
    data+=b''.join(struct.pack('<fff',v.x,v.z,v.y) for v in points)
    (out/(key+'.bytes')).write_bytes(data+struct.pack('<%di'%len(ids),*ids))
    print(key,len(ids)//3)
    ev.to_mesh_clear()
