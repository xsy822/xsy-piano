// Adapted from WebGL Fluid Simulation, Copyright (c) 2017 Pavel Dobryakov.
// MIT license in public/Fluid-LICENSE.txt. These GLSL ES 3 passes run only
// in the narrow strip above the strike line, behind the piano roll.
export const fieldVertex = `#version 300 es
precision highp float;
out vec2 uv;
void main(){
  uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
  gl_Position=vec4(uv*2.-1.,0.,1.);
}`

// Each stroke carries a key's center, width, upward impulse and color.
// A chord or a fast sweep is two draws total, regardless of the key count.
export const jetVertex = `#version 300 es
precision highp float;
uniform vec4 strokes[192];
out vec2 p;
flat out vec4 tint;
flat out float energy;
void main(){
  vec4 box=strokes[gl_InstanceID*2];
  tint=strokes[gl_InstanceID*2+1];
  p=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;
  gl_Position=vec4((vec2(box.x,.059+.017*tint.w)+p*box.yz)*2.-1.,0.,1.);
  energy=box.w;
}`
export const jetFragment = `#version 300 es
precision highp float;
in vec2 p;
flat in vec4 tint;
flat in float energy;
uniform int ink;
uniform float scale;
out vec4 frag;
void main(){
  float twist=sin((p.y+p.x*.29)*5.6+tint.w*5.);
  vec2 q=p+vec2(.19*twist,tint.w*p.x*.36);
  float tight=exp(-7.*dot(q,q)),broad=exp(-2.92*dot(p,p));
  if(ink==0){
    vec2 v=vec2(.84*tint.w+.65*twist-p.y*tint.w,1.4+.9*twist*p.x+tint.w*p.x*.7);
    frag=vec4(v*energy*scale*(tight+.26*broad),0.,1.);
  }else{
    float a=(3.4*tight+.52*broad)*sqrt(energy);
    vec3 dye=tint.rgb;
    frag=vec4(dye*a,a);
  }
}`

// All passes use texel centers. The velocity grid is independent from the
// finer dye grid and capped separately from the screen resolution.
export const fieldFragment = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 uv;
uniform vec2 pixel;
uniform float dt;
uniform float rotation;
uniform float intensity;
uniform sampler2D a;
uniform sampler2D b;
uniform int op;
out vec4 frag;
float lum(vec2 x){return texture(a,x).a;}
void main(){
  vec2 dx=vec2(pixel.x,0.);
  vec2 dy=vec2(0.,pixel.y);
  vec4 C=texture(a,uv);
  if(op==0){ // semi-Lagrangian advection of velocity
    vec2 p=uv-dt*pixel*C.xy;
    vec2 v=texture(a,p).xy;
    float boundary=smoothstep(-.04,.015,p.y);
    frag=vec4(v*exp(-1.50*dt)*boundary,0.,1.);
    return;
  }
  if(op==1){ // curl
    float z=texture(a,uv+dx).y-texture(a,uv-dx).y-texture(a,uv+dy).x+texture(a,uv-dy).x;
    frag=vec4(.5*z,0.,0.,1.);
    return;
  }
  if(op==2){ // restore the small vortices lost to bilinear filtering
    vec2 force=vec2(abs(texture(a,uv+dy).x)-abs(texture(a,uv-dy).x),
                    abs(texture(a,uv-dx).x)-abs(texture(a,uv+dx).x));
    force*=C.x*dt*rotation/(length(force)+.0001);
    vec2 v=texture(b,uv).xy+force;
    frag=vec4(clamp(v,vec2(-155.),vec2(155.)),0.,1.);
    return;
  }
  if(op==3){ // divergence and decayed previous pressure, packed together
    float l=uv.x<pixel.x?-C.x:texture(a,uv-dx).x;
    float r=uv.x>1.-pixel.x?-C.x:texture(a,uv+dx).x;
    float d=uv.y<pixel.y?-C.y:texture(a,uv-dy).y;
    float u=uv.y>1.-pixel.y?C.y:texture(a,uv+dy).y;
    frag=vec4(texture(b,uv).x*.72,(r-l+u-d)*.5,0.,1.);
    return;
  }
  if(op==4){ // Jacobi iterations, retaining divergence in green
    float sum=texture(a,uv+dx).x+texture(a,uv-dx).x+texture(a,uv+dy).x+texture(a,uv-dy).x;
    frag=vec4((sum-C.y)*.25,C.y,0.,1.);
    return;
  }
  if(op==5){ // remove the pressure gradient
    vec2 grad=vec2(texture(a,uv+dx).x-texture(a,uv-dx).x,
                   texture(a,uv+dy).x-texture(a,uv-dy).x);
    frag=vec4(texture(b,uv).xy-grad,0.,1.);
    return;
  }
  if(op==6){ // advect pigment with buoyancy and faster dissipation at height
    vec2 v=texture(b,uv).xy;
    vec2 p=uv-dt*(v*pixel+vec2(0.,.36));
    float edge=smoothstep(-.014,.012,p.y);
    frag=min(texture(a,p)*edge*exp(-dt*(1.48+uv.y*1.72)),vec4(16.));
    return;
  }
  // Backlight the folded edges of the plume. Nothing in this pass is drawn
  // above the configured band, nor over a note or its fingering label.
  float l=lum(uv-dx), r=lum(uv+dx), u=lum(uv+dy), d=lum(uv-dy);
  float glow=.25*(lum(uv-4.*dx)+lum(uv+4.*dx)+lum(uv+4.*dy)+lum(uv-4.*dy));
  vec2 slope=vec2(r-l,u-d);
  float rim=smoothstep(.02,.63,length(slope));
  float light=.56+.44*dot(normalize(vec3(slope,.22)),vec3(-.5,.61,.61));
  vec3 dye=C.rgb/(C.a+.0005);
  dye=pow(max(dye,vec3(.0)),vec3(1.42));
  vec3 axis=vec3(.57735027);
  float hue=rotation*(.20*sin(uv.x*31.+uv.y*2.)+.28*uv.y+.22*slope.x/sqrt(dot(slope,slope)+.03));
  vec3 c=clamp(dye*cos(hue)+cross(axis,dye)*sin(hue)+axis*dot(axis,dye)*(1.-cos(hue)),0.,1.);
  c=mix(c*.82,c*1.16,light);
  c=mix(c,vec3(1.),rim*.28*light+smoothstep(1.5,8.,C.a)*.41);
  float alpha=(1.-exp(-(C.a*2.14+glow*.45)))*(.79+rim*.32);
  // A plume with competing pigments should recede between attacks.
  // Keep the bright base and the fine rim, soften the greyer wake.
  float chroma=max(max(dye.r,dye.g),dye.b)-min(min(dye.r,dye.g),dye.b);
  alpha*=mix(.60,1.,max(rim,smoothstep(.11,.53,chroma)));
  alpha*=1.-smoothstep(.38,.91,uv.y);
  frag=vec4(c*(1.03+.31*light),clamp(alpha*intensity,0.,.85));
}`
