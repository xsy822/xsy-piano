// Orthographic rendering of a procedural solid. Each tapered phalanx,
// metacarpal, palm and forearm has an upper and lower surface. A smooth
// union gives one continuous optical thickness even at overlapping joints.
// All distances are expressed in white keys, independent of resolution.
export const glassFragment = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 p;
out vec4 frag;
uniform vec4 joints[20];
uniform float press[5];
uniform float side;
uniform vec2 turn;
uniform vec4 tone;
uniform vec4 frame;
uniform vec2 viewport;
uniform sampler2D keyboard;
uniform float keyHeight;
uniform int crystal;

float footprint=25.;
float front=-30.;
float back=30.;
float contact=0.;
float polish=0.;
vec2 local;
vec2 surface=vec2(0.);
vec2 underside=vec2(0.);
mat2 palm;

float softMin(float a,float b,float k){
  float f=max(k-abs(a-b),0.);
  return min(a,b)-.25*f*f/k;
}
void lens(float radial,float width,float z,float depth,float softness,vec2 slope){
  footprint=softMin(footprint,(radial-1.)*width,softness);
  float q=1.-radial*radial;
  // Continue the profile a fraction beyond the tangent so a derivative
  // can be evaluated at the rim without a discontinuity.
  float halfDepth=depth*(sqrt(max(.048,q))+min(0.,q-.048)*2.23);
  float k=softness*1.55;
  float top=z+halfDepth;
  // Blend analytic surface normals at a joint, avoiding the alternating
  // two-pixel stripes that screen-space depth derivatives produce in motion.
  float h=clamp(.5+.5*(top-front)/k,0.,1.);
  vec2 tangent=slope*depth/sqrt(max(.045,q));
  surface=mix(surface,tangent,h);
  float bottom=z-halfDepth;
  float lowerBlend=clamp(.5+.5*(back-bottom)/(softness*1.45),0.,1.);
  underside=mix(underside,tangent,lowerBlend);
  front=-softMin(-front,-top,k);
  back=softMin(back,z-halfDepth,softness*1.45);
}
void oval(vec2 center,vec2 extent,float z,float depth,float softness){
  vec2 r=(local-center)/extent;
  lens(length(r),min(extent.x,extent.y),z,depth,softness,palm*(r/extent));
}
void sweep(vec4 a,vec4 b,float depth,float smoothing) {
  vec2 ab=b.xy-a.xy;
  float u=clamp(dot(p-a.xy,ab)/max(dot(ab,ab),.0001),0.,1.);
  vec4 m=mix(a,b,u);
  float r=m.w*(1.-.034*sin(3.14159*u));
  vec2 delta=(p-m.xy)/r;
  vec2 slope=delta/r;
  float taper=(a.z-b.z)*.35*min(1.,length(ab)*1.5);
  slope+=taper*ab/(r*max(.3,dot(ab,ab)))*smoothstep(0.,.28,min(u,1.-u));
  lens(length(delta),r,m.z,r*depth,smoothing,slope);
}
// Continuous longitudinal tangents at PIP and DIP. The radius changes
// along each segment but a knuckle must not look like a separate bead.
float incline(vec4 a,vec4 b){
  return clamp((a.z-b.z)/max(.38,length(b.xy-a.xy)),-.82,.82);
}
void bone(vec4 a,vec4 b,float u0,float u1,bool end,float join){
  vec2 ab=b.xy-a.xy;
  float len=max(.005,length(ab));
  vec2 axis=ab/len;
  float t=clamp(dot(p-a.xy,axis)/len,0.,1.);
  vec4 m=mix(a,b,t);
  vec2 delta=p-m.xy;
  float radius=m.w*(1.-.021*sin(t*3.14159));
  float radial=length(delta)/radius;
  float arc=dot(delta,axis);
  float cap=end&&arc>0.?1.:.06;
  float longitudinal=mix(u0,u1,smoothstep(.0,1.,t));
  vec2 slope=(delta-axis*arc*(1.-cap))/(radius*radius);
  slope+=axis*(longitudinal+.042*cos(3.14159*t))*sqrt(max(.035,1.-radial*radial))/radius;
  lens(radial,radius,m.z,radius,join,slope);
}
void geometry(){
  palm=mat2(turn.x,turn.y,-turn.y,turn.x);
  local=transpose(palm)*p;
  vec2 wrist=palm*vec2(.04*side,2.24);
  sweep(vec4(wrist,1.03,.99),vec4(wrist.x+.31*side-.72*turn.y,6.6,.86,1.24),.70,.33);
  oval(vec2(-.01*side,1.19),vec2(1.48,1.74),1.03,.69,.32);
  oval(vec2(.02*side,.49),vec2(1.54,1.04),1.065,.54,.36);
  oval(vec2(-.72*side,1.34),vec2(.84,1.09),.91,.58,.21);
  for(int finger=0;finger<5;finger++){
    int i=finger*4;
    vec4 a=joints[i],b=joints[i+1],c=joints[i+2],e=joints[i+3];
    float force=press[finger];
    bool thumb=finger==0;
    // The back of the hand rises towards the knuckles, then folds
    // over the proximal joint. The thenar pad follows thumb opposition.
    vec2 heel=palm*vec2(a.x*.42,thumb?1.61:1.88);
    sweep(vec4(heel,1.02,thumb?.56:.355),vec4(a.xy,a.z+.04,a.w*1.07),1.04,thumb?.3:.235);
    c.w*=1.+.03*force;
    e.w*=.93+.065*force;
    float s0=incline(a,b)*.42, s1=incline(a,c), s2=incline(b,e), s3=incline(c,e);
    bone(a,b,s0,s1,false,thumb?.26:.18);
    bone(b,c,s1,s2,false,.105);
    bone(c,e,s2,s3,true,.09);
    vec2 v=p-e.xy;
    vec2 axis=(e.xy-c.xy)/max(.001,length(e.xy-c.xy));
    vec2 nail=vec2(dot(v,vec2(-axis.y,axis.x)),dot(v,axis)+.115)/e.w;
    polish=max(polish,1.-smoothstep(.36,.88,length(nail*vec2(1.24,.93))));
    contact=max(contact,force*exp(-dot(v,v)/(1.47*e.w*e.w)));
  }
}
vec3 keys(vec2 xy){
  vec2 coord=xy/vec2(viewport.x,keyHeight);
  vec3 base=texture(keyboard,clamp(coord,vec2(.0001),vec2(.9999))).rgb;
  return mix(base,vec3(.038,.056,.116),smoothstep(.983,1.018,coord.y));
}
float panelLight(vec3 ray,vec3 direction,float sharpness){
  float d=max(0.,dot(ray,normalize(direction)));
  return pow(d,sharpness);
}
void main(){
  geometry();
  float px=1./max(4.,frame.z);
  float aa=max(.01,px*.73);
  float coverage=1.-smoothstep(-aa,aa,footprint);
  float hand=smoothstep(-.19,.67,local.y)*(1.-smoothstep(1.98,2.66,local.y));
  // A shallow dorsal arch joins the knuckles to the heel of the hand.
  vec2 arch=palm*vec2(.065*sin((local.x+side*.03)*8.4*(1.+.135*local.y)),.12*(local.y-.55));
  surface+=arch*hand;
  vec3 n=normalize(vec3(surface,1.));
  float fade=1.-smoothstep(2.21,5.27,p.y);
  if(coverage<.001){
    // Soft contact shadow between the palm and the playing surface.
    float shade=.18*exp(-8.*max(0.,footprint));
    frag=vec4(.02,.04,.1,shade*tone.a*fade);
    return;
  }
  vec2 xy=frame.xy+p*frame.zw;
  float thickness=clamp(front-back,.055,1.83);
  vec3 v=normalize(vec3(.11*(.5-xy.x/viewport.x),.14,1.));
  vec3 reflected=reflect(-v,n);
  vec3 transmitted=refract(-v,n,1./1.46);
  float cosine=clamp(dot(n,v),0.,1.);
  float fresnel=.042+.958*pow(1.-cosine,4.);
  float border=1.-smoothstep(px*.2,px*1.36,-footprint);
  float inner=1.-smoothstep(px*1.22,px*2.21,-footprint);
  float edge=max(fresnel,border*.73);
  // Approximate the second refraction at the lower envelope. Use the
  // internally reflected environment near grazing angles instead of a
  // discontinuous black edge at the critical angle.
  vec3 exitNormal=normalize(vec3(-underside*.57,1.));
  float incidence=max(0.,dot(-transmitted,exitNormal));
  float trapped=1.-smoothstep(.741,.906,incidence);
  vec3 outgoing=refract(transmitted,exitNormal,1.46);
  vec2 offset=(transmitted.xy+v.xy)*(thickness*.96+.45);
  offset+=mix(outgoing.xy+v.xy,transmitted.xy+v.xy,trapped)*min(.46,max(.11,back));
  vec3 through=keys(xy+offset*frame.zw);
  vec2 intoPalm=xy+(offset*.72+reflected.xy*.51)*frame.zw;
  vec3 bounce=keys(intoPalm);
  through=mix(through,bounce,.25*trapped);
  float below=smoothstep(.80,1.12,xy.y/keyHeight);
  float taper=1.-smoothstep(2.3,4.4,p.y);
  float absorption=1.-exp(-(.39+thickness*.69));
  vec3 tint=pow(tone.rgb,vec3(1.31));
  vec3 base=through*mix(vec3(.70),tint*.53,absorption);
  base+=tint*(.24+.14*thickness);
  base+=tint*(.20+.115*surface.y/(1.+abs(surface.y)))*below;
  base*=1.-.21*inner;
  // Bright overhead soft boxes and the darker reflected horizon keep
  // clear crystal legible on both the black and the white keys.
  float soft=panelLight(reflected,vec3(-.52,-.7,.63),6.);
  float key=panelLight(reflected,vec3(-.52,-.57,.72),50.);
  float sash=exp(-pow(abs(reflected.x+.78*side+reflected.y*.23)*9.,2.))*smoothstep(-.55,.25,reflected.z);
  float strip=exp(-pow(abs(reflected.y+.78-reflected.x*.17)*11.,2.))*smoothstep(-.25,.41,reflected.z);
  float rim=panelLight(reflected,vec3(.60,.42,-.76),4.);
  vec3 env=mix(tint*.51,vec3(.89,.98,1.),.27+soft*.44);
  vec3 c=mix(base,env,edge);
  // Studio strips reflect into the rim, including the otherwise unlit
  // portion of the wrist beyond the lower edge of the keyboard.
  float contours=1.-smoothstep(.09,.99,cosine);
  float sideLight=smoothstep(.24,.98,abs(reflected.x-.24*reflected.y));
  float glint=pow(max(0.,1.-abs(reflected.x-side*.67+.23*reflected.y)),9.);
  float wristLight=exp(-pow(abs(local.y-2.73-.29*local.x)*1.59,2.));
  c+=tone.rgb*(.11*sideLight+.13*contours+.18*wristLight*below)*taper;
  c+=mix(tint,vec3(.97),.53)*(.32*glint+.08*sideLight)*below;
  c+=vec3(.85,.965,1.)*(.112*soft+.44*key+.23*sash+.24*strip+.079*polish);
  c+=tone.rgb*(rim*.25+.06*smoothstep(.23,.69,thickness));
  c=mix(c,mix(tone.rgb,vec3(1.),.89),.72*border);
  if(crystal==1){
    vec3 cool=vec3(.79,.87,.998);
    vec3 reflectedKeys=keys(xy+reflected.xy*frame.zw*(1.59+thickness*.6));
    float innerReflection=smoothstep(.05,.91,abs(reflected.x+.3*reflected.y));
    float strokeMask=1.-smoothstep(px*.36,px*1.01,-footprint);
    vec3 windowColor=through*vec3(.56,.59,.62)+cool*(.11+.085*thickness);
    windowColor=mix(windowColor,reflectedKeys*vec3(.5,.57,.68),innerReflection*.34);
    windowColor+=tone.rgb*(.062+.15*below);
    windowColor*=1.-.48*inner-.18*contours;
    windowColor+=cool*(sideLight*.19+.05+.16*below+.1*soft+.47*rim);
    windowColor+=vec3(.92,.97,1.)*(.47*key+.49*sash+.34*strip+.22*glint+.07*polish);
    windowColor=mix(windowColor,vec3(1.),.9*strokeMask);
    float wrist=exp(-((local.y-2.44)*(local.y-2.44)+local.x*local.x)*1.2);
    c=mix(windowColor,tone.rgb,.45*contact+.25*wrist);
    c+=tone.rgb*(.43*wrist+.29*contact);
  }
  // Soft, continuous reflections along the dorsal arch. These move with
  // the wrist, giving the palm shape even past the edge of the key bed.
  float ledge=.72*reflected.x+.28*reflected.y;
  float bar=exp(-pow(abs(ledge-.56*side)*10.,2.));
  float longLight=exp(-pow(abs(reflected.y-.5+.26*reflected.x)*7.2,2.));
  float core=exp(-pow(abs(reflected.x+.12*side)*2.,2.));
  float archMask=smoothstep(-.31,.72,local.y)*below;
  vec3 white=mix(tone.rgb,vec3(.94,.98,1.),crystal==1?.84:.59);
  c*=1.-.092*core*archMask-.082*trapped;
  c+=white*((.215*bar+.116*longLight+.07*sideLight)*archMask+.19*trapped*edge);
  c+=contact*(vec3(.21)+tone.rgb*.19);
  c=mix(c,vec3(1.),.52*smoothstep(.68,1.,contact));
  frag=vec4(c,coverage*fade*tone.a*(.94+.06*edge));
}`
