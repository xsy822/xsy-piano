// A single clean contour per hand. The joint rig is projected onto the
// keyboard plane, merging the tapered fingers, thumb web and the wrist before
// any colour is applied. Overlapping segments never darken the palm.
export const handVertex = `#version 300 es
precision highp float;
uniform vec2 viewport;
uniform vec4 frame;
out vec2 p;
void main(){
  vec2 uv=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));
  p=(uv-vec2(.5,.5))*vec2(12.5,12.);
  vec2 pos=(frame.xy+p*frame.zw)/viewport;
  gl_Position=vec4(pos.x*2.-1.,1.-pos.y*2.,0.,1.);
}`

export const handFragment = `#version 300 es
precision highp float;
in vec2 p;
out vec4 frag;
uniform vec4 joints[20];
uniform float press[5];
uniform float side;
uniform vec2 turn;
vec2 local;
uniform vec4 tone;
uniform vec4 frame;
float sd=50.;
void joinShape(float d,float r){
  float h=max(r-abs(sd-d),0.);
  sd=min(sd,d)-h*h*.25/r;
}
void ellipse(vec2 center,vec2 radius,float softness){
  joinShape((length((local-center)/radius)-1.)*min(radius.x,radius.y),softness);
}
void taper(vec4 start,vec4 finish,float softness){
  vec2 axis=finish.xy-start.xy;
  float t=clamp(dot(p-start.xy,axis)/max(dot(axis,axis),.00001),0.,1.);
  vec4 a=mix(start,finish,t);
  joinShape(length(p-a.xy)-a.w,softness);
}
void main(){
  // Wrist, palm and the curved rim at the base of the fingers.
  mat2 palm=mat2(turn.x,turn.y,-turn.y,turn.x);
  local=transpose(palm)*p;
  vec2 wrist=palm*vec2(.04*side,2.16);
  taper(vec4(wrist,0.,.98),vec4(wrist.x+.26*side-.72*turn.y,5.9,0.,1.13),.20);
  ellipse(vec2(-.01*side,1.07), vec2(1.52,1.7),.39);
  ellipse(vec2(.03*side,.49), vec2(1.57,1.),.27);
  ellipse(vec2(-.67*side,1.31),vec2(.86,1.15),.19);
  for(int finger=0;finger<5;finger++){
    int j=finger*4;
    vec4 a=joints[j],b=joints[j+1],c=joints[j+2],e=joints[j+3];
    float r=press[finger]*.012;
    c.w+=r;
    e.w+=r;
    taper(a,b,finger==0?.30:.17);
    taper(b,c,.04);
    taper(c,e,.04);
  }
  float pixel=max(.012,fwidth(p.x));
  float aa=pixel*.63;
  float stroke=clamp(1.2*pixel,.035,.11);
  float edge=1.-smoothstep(-stroke-aa,-stroke+aa,sd);
  float cover=1.-smoothstep(-aa,aa,sd);
  float fade=1.-smoothstep(2.3,5.35,p.y);
  float lift=1.-smoothstep(-2.4,2.6,p.y);
  vec3 fill=mix(tone.rgb*.97,mix(tone.rgb,vec3(1.),.12),lift);
  vec3 line=mix(tone.rgb*.74,vec3(.14,.18,.24),.12);
  vec3 rgb=mix(line,fill,edge);
  frag=vec4(rgb,cover*fade*tone.a);
}`
