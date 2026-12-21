import bpy as b, math as m, os, sys
from mathutils import Vector
p=b.ops
p.wm.read_factory_settings(use_empty=True)
s=b.context.scene
out=os.path.dirname(os.path.abspath(__file__))
def mat(n,c,metal=0,rough=.36):
 a=b.data.materials.new(n); a.use_nodes=True
 bs=a.node_tree.nodes.get('Principled BSDF')
 col=tuple((int(c[i:i+2],16)/255)**2.2 for i in (0,2,4))+(1,)
 bs.inputs['Base Color'].default_value=col;bs.inputs['Metallic'].default_value=metal;bs.inputs['Roughness'].default_value=rough;a.diffuse_color=col;return a
green=mat('Petrol enamel','175359',.25);dark=mat('Black tea','122933',.15);gold=mat('Aged brass','DDA553',.62,.32);iv=mat('Porcelain','F9E5BB');red=mat('Vermilion','C74632',.15);mint=mat('Jade','45CDB6');black=mat('Rubber','172029');paper=mat('Parchment','DDBF89');sky=mat('Indigo','4662AB')
def empty(n,loc):
 a=b.data.objects.new(n,None);s.collection.objects.link(a);a.location=loc;a.empty_display_size=.035;return a
root=empty('R01_Panel',(0,0,0))
def obj(n,loc,c,par,r=0):
 a=b.context.object;a.name=n;a.parent=par;a.location=loc;a.data.materials.append(c)
 if r:
  mod=a.modifiers.new('Rolled edges','BEVEL');mod.width=r;mod.segments=3;mod.harden_normals=True
  a.modifiers.new('Face normals','WEIGHTED_NORMAL')
 return a
def box(n,x,y,z,w,d,h,c,r=.003,par=root):
 p.mesh.primitive_cube_add(size=1);a=b.context.object;a.dimensions=(w,d,h);p.object.transform_apply(location=False,rotation=False,scale=True);return obj(n,(x,y,z),c,par,r)
def disc(n,x,y,z,r,d,c,par=root,axis='y',v=32):
 p.mesh.primitive_cylinder_add(vertices=v,radius=r,depth=d);a=obj(n,(x,y,z),c,par,min(.002,d*.22));a.rotation_euler[0 if axis=='y' else 1]=m.pi/2 if axis!='z' else 0;return a
def line(n,pts,c,r=.006,par=root):
 cu=b.data.curves.new(n,'CURVE');cu.dimensions='3D';cu.bevel_depth=r;cu.bevel_resolution=2;cu.resolution_u=12
 sp=cu.splines.new('BEZIER');sp.bezier_points.add(len(pts)-1)
 for pt,co in zip(sp.bezier_points,pts):pt.co=co;pt.handle_left_type='AUTO';pt.handle_right_type='AUTO'
 a=b.data.objects.new(n,cu);s.collection.objects.link(a);a.parent=par;cu.materials.append(c);return a
def label(n,t,x,y,z,h,c,par=root):
 p.object.text_add();a=obj(n,(x,y,z),c,par);a.rotation_euler.x=m.pi/2;a.data.body=t;a.data.align_x='CENTER';a.data.align_y='CENTER';a.data.size=h;a.data.extrude=.0006;return a
box('Housing',0,0,.46,.70,.21,.92,green,.032)
box('Trim',0,-.103,.46,.654,.024,.87,gold,.019)
box('Recess',0,-.116,.46,.632,.023,.848,dark,.013)
box('Board',0,-.129,.46,.595,.018,.81,green,.01)
for x in (-.274,.274):
 for z in (.08,.84):
  disc('Screw',x,-.141,z,.012,.009,gold);box('Slot',x,-.146,z,.014,.002,.002,dark,.0004).rotation_euler.y=.6
box('Title',0,-.142,.802,.446,.013,.074,gold,.006)
label('Name','S T A R L I G H T    /    0 1',0,-.15,.802,.031,dark)
for i,(z,c) in enumerate(zip([.65,.462,.274],[mint,iv,red])):
 for side,x in [('A',-.18),('B',.18)]:
  key=side+str(i+1)
  disc('Socket_'+key,x,-.155,z,.057,.036,gold)
  disc('Insulator_'+key,x,-.177,z,.046,.022,iv)
  disc('Jack_'+key,x,-.192,z,.03,.02,black)
  disc('Contact_'+key,x,-.203,z,.012,.006,gold)
  label('Tag_'+key,key,x*1.43,-.144,z,.032,iv)
 disc('Bezel_'+str(i+1),0,-.15,z+.039,.022,.017,gold)
 disc('Lamp_'+str(i+1),0,-.162,z+.039,.016,.012,mint if i==0 else dark)
for i,(a,j,c) in enumerate([(0,0,mint),(1,2,red)]):
 z=.65-.188*a;zz=.65-.188*j
 line(['Wire_OK','Wire_Cut'][i],[(-.18,-.23,z),(-.145,-.31,z-.026),(-.015,-.332,(z+zz)/2-.062),(.14,-.285,zz-.029),(.18,-.23,zz)],c,.011)
 for x,h in [(-.18,z),(.18,zz)]:
  disc('Plug',x,-.219,h,.027,.047,c);disc('Ferrule',x,-.239,h,.019,.016,gold)
for i,t in enumerate((-.025,0,.025)):
 box('FaultStripe',t,-.34,.293-t*.68,.009,.012,.024,iv,.002).rotation_euler.y=-.56
for i,g in enumerate(['Cable_1','Cable_2']):
 group=empty(g,(0,0,0));group.parent=root
 for key in ('Plug','Ferrule'):
  for idx in [2*i,2*i+1]:
   child=b.data.objects[key+('.%03d'%idx if idx else '')];child.parent=group
 b.data.objects[['Wire_OK','Wire_Cut'][i]].parent=group
 if i:
  for o in s.objects:
   if o.name.startswith('FaultStripe'):o.parent=group
for z in [.16,.46,.76]:box('HingeBlock',-.34,-.269,z,.027,.29,.068,green)

box('ControlPlate',0,-.15,.133,.441,.02,.09,dark,.006)
label('Test','T E S T',-.126,-.162,.135,.033,iv)
lever=empty('Test_Lever',(.022,-.17,.131));lever.parent=root
disc('Axle',0,0,0,.021,.085,gold,lever,'x')
box('LeverStem',0,-.055,0,.022,.115,.018,gold,.004,lever)
disc('Grip',0,-.112,0,.022,.115,red,lever,'x')
for j in range(5):box('Vent',.115+j*.019,-.164,.135,.008,.004,.05,green,.001)
for x in [-.333,.333]:box("Wall",x,-.239,.46,.033,.29,.914,green,.009)
for z in [.018,.902]:box("Rim",0,-.239,z,.641,.29,.033,green,.009)
door=empty('Door_Hinge',(-.351,-.414,.46));door.parent=root
box('Door',.35,0,0,.695,.047,.916,green,.019,door)
box('InsideTrim',.35,.024,0,.61,.009,.82,gold,.004,door)
box('Inside',.35,.031,0,.585,.012,.793,dark,.005,door)
box('Diagram',.35,.042,.07,.48,.008,.536,paper,.004,door)
def doorlabel(t,x,z,h):
 a=label('DiagramText',t,x,.048,z,h,dark,door);a.rotation_euler.z=m.pi
doorlabel('CAROUSEL',.35,.271,.055)
doorlabel('A 1    -    B 1',.35,.15,.05)
doorlabel('A 2    -    B 2',.35,.046,.05)
doorlabel('A 3    -    B 3',.35,-.058,.05)
doorlabel('SERVICE    /    R01',.35,-.145,.028)
for x in [.18,.52]:disc('Pin',x,.052,.297,.014,.014,red,door)
for z in [-.26,-.294,-.328]:box('Grille',.35,.043,z,.36,.012,.013,green,.003,door)
box('OuterBadge',.35,-.028,.11,.48,.02,.14,gold,.01,door);label('OuterText','R  0  1',.35,-.041,.11,.082,dark,door)
box('Handle',.614,-.055,-.06,.032,.067,.19,gold,.012,door)
for z in [.16,.46,.76]:disc('Hinge',-.351,-.414,z,.022,.105,gold,root,'z')
door.rotation_euler.z=m.radians(-158)
p.object.select_all(action='DESELECT')
for a in list(s.objects):
 if a.type in ('CURVE','FONT'):a.select_set(True);b.context.view_layer.objects.active=a
p.object.convert(target='MESH')
p.object.select_all(action='SELECT')
p.export_scene.gltf(filepath=out+'/R01_Panel.glb',export_format='GLB',use_selection=True,export_apply=True,export_yup=True)
s.world=b.data.worlds.new('Studio');s.world.color=(.043,.065,.083)
def aim(a):a.rotation_euler=(Vector((-.27,-.1,.46))-a.location).to_track_quat('-Z','Y').to_euler()
for loc,pow,size in [((-1,-2,2),90,2),((2,-1,1),55,1),((0,1,2),100,1)]:
 p.object.light_add(type='AREA',location=loc);a=b.context.object;a.data.energy=pow;a.data.shape='DISK';a.data.size=size;aim(a)
p.object.camera_add(location=(-.55,-3,1.13));s.camera=b.context.object;aim(s.camera);s.camera.data.type='ORTHO';s.camera.data.ortho_scale=1.63
s.render.engine='CYCLES';s.cycles.samples=48;s.cycles.use_denoising=False;s.render.resolution_x=1080;s.render.resolution_y=800;s.render.resolution_percentage=100;s.render.filepath=out+'/R01_Preview.png'
s.render.use_file_extension=True
b.context.preferences.filepaths.save_version=0
p.wm.save_as_mainfile(filepath=out+'/R01_Panel.blend')
p.render.render(write_still=True)
