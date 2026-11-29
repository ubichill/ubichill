"use strict";var __ubichillModuleExports=(()=>{var oe=Object.defineProperty;var xt=Object.getOwnPropertyDescriptor;var St=Object.getOwnPropertyNames;var vt=Object.prototype.hasOwnProperty;var Rt=(e,t)=>{for(var r in t)oe(e,r,{get:t[r],enumerable:!0})},kt=(e,t,r,n)=>{if(t&&typeof t=="object"||typeof t=="function")for(let o of St(t))!vt.call(e,o)&&o!==r&&oe(e,o,{get:()=>t[o],enumerable:!(n=xt(t,o))||n.enumerable});return e};var gt=e=>kt(oe({},"__esModule",{value:!0}),e);var tn={};Rt(tn,{config:()=>qt});function N(e){let t={value:e>>>0};return()=>{t.value=t.value+1831565813>>>0;let r=Math.imul(t.value^t.value>>>15,t.value|1),n=r+Math.imul(r^r>>>7,r|61)^r;return((n^n>>>14)>>>0)/4294967296}}function pe(e,t){let r=Math.imul((e^2654435769)>>>0,2246822507),n=Math.imul((r^t+1663821227)>>>0,3266489909);return(n^n>>>16)>>>0}var c=(e,t,r)=>t+(r-t)*e();function xe(e,t,r){if(!(e>0&&t>0))return[];let n=N(r+977),o=Math.round(Math.min(10,Math.max(4,e*t/22e4))),u=Math.min(e,t);return Array.from({length:o},(i,s)=>{let l=s%5===4;return{x:c(n,e*.02,e*.98),y:l?c(n,t*.62,t*.84):c(n,t*.08,t*.66),radius:u*(l?c(n,.02,.045):c(n,.04,.13)),tone:l?2:n()<.6?0:1,brightness:l?c(n,.16,.26):c(n,.1,.22),depth:c(n,.75,1.25),driftX:c(n,10,36),driftY:c(n,6,22),speed:c(n,.03,.08),phase:n()*Math.PI*2}})}function Se(e,t){return{x:e.x+e.driftX*Math.sin(t*e.speed+e.phase),y:e.y+e.driftY*Math.sin(t*e.speed*.7+e.phase*2.1)}}function ve(e,t,r=2){if(!(t>0)||e.length<2)return[];let n=t,o=(s,l)=>`${s},${l}`,u=new Map;e.forEach((s,l)=>{let y=o(Math.floor(s.x/n),Math.floor(s.y/n)),v=u.get(y);v?v.push(l):u.set(y,[l])});let i=new Set;return e.flatMap((s,l)=>{let y=Math.floor(s.x/n),v=Math.floor(s.y/n);return[-1,0,1].flatMap(h=>[-1,0,1].flatMap(k=>u.get(o(y+h,v+k))??[])).filter(h=>h!==l).map(h=>({j:h,d:Math.hypot((e[h]?.x??0)-s.x,(e[h]?.y??0)-s.y)})).filter(({d:h})=>h<=t).sort((h,k)=>h.d-k.d||h.j-k.j).slice(0,r).flatMap(({j:h})=>{let k=l<h?[l,h]:[h,l],g=`${k[0]}-${k[1]}`;return i.has(g)?[]:(i.add(g),[k])})})}function Et(e,t){if(!(t>0)||!(e>=0))return 0;let r=Math.min(1,Math.max(0,(e-t*.3)/(t*.7)));return 1-r*r*(3-2*r)}function Re(e,t,r,n,o){return t.flatMap(([u,i])=>{let s=e[u],l=e[i];if(!s||!l)return[];let y=Math.hypot(s.x+o.x-r.x,s.y+o.y-r.y),v=Math.hypot(l.x+o.x-r.x,l.y+o.y-r.y),P=Et(Math.max(y,v),n);return P>.01?[{a:u,b:i,strength:P}]:[]})}var Mt=[{baseline:.855,amplitude:.045,depth:.62},{baseline:.915,amplitude:.05,depth:1}];function ke(e,t,r,n){if(!(e>0&&t>0))return[];let o=-r,u=e+r*2,s=Math.ceil(u/6)+1;return Mt.map((l,y)=>{let v=N(n+101+y*31),P=Math.max(e,t*1.6),h=[.85,.32,.12,.045].map((E,M)=>({frequency:Math.PI*2/(P*E*c(v,.85,1.2)),phase:v()*Math.PI*2,weight:[.5,.27,.15,.08][M]??0})),k=Array.from({length:s},(E,M)=>o+u*M/(s-1)),g=k.map(E=>{let M=h.reduce((G,V)=>G+V.weight*Math.sin(E*V.frequency+V.phase),0);return t*(l.baseline-l.amplitude*(.5+.5*M))});return{xs:k,tops:g,depth:l.depth}})}var ae=3.6,At=.4;function Ct(e,t,r,n){let o=N(pe(n,e));if(o()>=At)return null;let i=(o()<.5?c(o,18,38):c(o,142,162))*Math.PI/180,s=Math.min(t,r);return{start:e*ae+o()*ae*.5,duration:c(o,.7,1.3),from:[c(o,t*.1,t*.9),c(o,r*.04,r*.45)],direction:[Math.cos(i),Math.sin(i)],travel:s*c(o,.22,.4),trail:c(o,90,190)*Math.min(1.5,Math.max(.7,s/900))}}function ge(e,t,r,n){if(!(t>0&&r>0)||!Number.isFinite(e)||e<0)return[];let o=Math.floor(e/ae);return[o-1,o].filter(u=>u>=0).flatMap(u=>{let i=Ct(u,t,r,n);if(!i)return[];let s=(e-i.start)/i.duration;if(s<0||s>1)return[];let l=1-(1-s)**2,y=[i.from[0]+i.direction[0]*i.travel*l,i.from[1]+i.direction[1]*i.travel*l],v=i.trail*Math.min(1,s*4)*(1-s*.4),P=[y[0]-i.direction[0]*v,y[1]-i.direction[1]*v];return[{head:y,tail:P,alpha:Math.sin(Math.PI*s)**.6}]})}var Ae=["auto","night","dusk"];function m(e){let t=/^#?([0-9a-f]{6})$/i.exec(e.trim()),r=t?.[1]?Number.parseInt(t[1],16):0;return[(r>>16&255)/255,(r>>8&255)/255,(r&255)/255]}var Y={night:{sky:[m("#050b1f"),m("#081845"),m("#0e2c72"),m("#1f4fa3")],horizonGlow:m("#3f86e0"),milkyWay:m("#9bb8ff"),milkyWayCore:m("#f0e2ff"),milkyWayStrength:.5,nebula:[m("#2f6fd6"),m("#6a4fd0")],starVisibility:1,starWhite:m("#f4f8ff"),starWarm:m("#ffe2b8"),starCool:m("#a9c8ff"),glassEdge:m("#eef5ff"),glassFill:m("#9cc4ff"),bokeh:[m("#4f9dff"),m("#8a74ff"),m("#ff8f3f")],line:m("#9fd8ff"),meteor:m("#f2f7ff"),hillFar:[m("#0d2152"),m("#081538")],hillNear:[m("#061030"),m("#030818")]},dusk:{sky:[m("#0a0c2a"),m("#2a2466"),m("#8a4a86"),m("#f0915e")],horizonGlow:m("#ffb877"),milkyWay:m("#c9b8ff"),milkyWayCore:m("#ffe1d0"),milkyWayStrength:.22,nebula:[m("#c2569a"),m("#5b4fd6")],starVisibility:.6,starWhite:m("#fff6ee"),starWarm:m("#ffd29a"),starCool:m("#c9c4ff"),glassEdge:m("#fff1e6"),glassFill:m("#ffc9b0"),bokeh:[m("#ff9f6b"),m("#c27cff"),m("#ffd27a")],line:m("#ffe6d6"),meteor:m("#fff4ea"),hillFar:[m("#3a2050"),m("#24143a")],hillNear:[m("#1a0f2c"),m("#0d0819")]}},Ee=(e,t,r)=>{let n=Math.min(1,Math.max(0,(r-e)/(t-e)));return n*n*(3-2*n)};function Pt(e){if(!Number.isFinite(e))return 0;let t=(e%24+24)%24;return Ee(15.5,16.5,t)*(1-Ee(18.5,19.5,t))}var Me=48;function Tt(e){return Math.round(Math.min(1,Math.max(0,e))*Me)/Me}var wt=(e,t,r)=>[e[0]+(t[0]-e[0])*r,e[1]+(t[1]-e[1])*r,e[2]+(t[2]-e[2])*r];function _t(e,t,r){let n=(o,u)=>wt(o,u,r);return{sky:[n(e.sky[0],t.sky[0]),n(e.sky[1],t.sky[1]),n(e.sky[2],t.sky[2]),n(e.sky[3],t.sky[3])],horizonGlow:n(e.horizonGlow,t.horizonGlow),milkyWay:n(e.milkyWay,t.milkyWay),milkyWayCore:n(e.milkyWayCore,t.milkyWayCore),milkyWayStrength:e.milkyWayStrength+(t.milkyWayStrength-e.milkyWayStrength)*r,nebula:[n(e.nebula[0],t.nebula[0]),n(e.nebula[1],t.nebula[1])],starVisibility:e.starVisibility+(t.starVisibility-e.starVisibility)*r,starWhite:n(e.starWhite,t.starWhite),starWarm:n(e.starWarm,t.starWarm),starCool:n(e.starCool,t.starCool),glassEdge:n(e.glassEdge,t.glassEdge),glassFill:n(e.glassFill,t.glassFill),bokeh:[n(e.bokeh[0],t.bokeh[0]),n(e.bokeh[1],t.bokeh[1]),n(e.bokeh[2],t.bokeh[2])],line:n(e.line,t.line),meteor:n(e.meteor,t.meteor),hillFar:[n(e.hillFar[0],t.hillFar[0]),n(e.hillFar[1],t.hillFar[1])],hillNear:[n(e.hillNear[0],t.hillNear[0]),n(e.hillNear[1],t.hillNear[1])]}}function Ce(e,t){return e==="night"?0:e==="dusk"?1:Tt(Pt(t))}function Pe(e){return e<=0?Y.night:e>=1?Y.dusk:_t(Y.night,Y.dusk,e)}var ie=900,se=_e([-.35,-.55,1]);function _e(e){let t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]}function Te(e,t,r){let n=Math.cos(r),o=Math.sin(r),[u,i,s]=t,l=u*e[0]+i*e[1]+s*e[2],y=[i*e[2]-s*e[1],s*e[0]-u*e[2],u*e[1]-i*e[0]];return[e[0]*n+y[0]*o+u*l*(1-n),e[1]*n+y[1]*o+i*l*(1-n),e[2]*n+y[2]*o+s*l*(1-n)]}var we=e=>_e([c(e,-1,1),c(e,-1,1),c(e,-.4,.4)]),Ft=[{perMegapixel:1.6,size:[150,250],depth:[.55,.75]},{perMegapixel:2.6,size:[60,120],depth:[.4,.65]},{perMegapixel:5.5,size:[16,44],depth:[.25,.5]}];function Fe(e,t,r){if(!(e>0&&t>0))return[];let n=N(r+4243),o=e*t/1e6,u=[];for(let i of Ft){let s=Math.max(1,Math.round(i.perMegapixel*o));for(let l of Array.from({length:s},(y,v)=>v)){let y=c(n,i.size[0],i.size[1])*Math.min(1.4,Math.max(.6,Math.sqrt(o))),v=[1,1,.75,1.35,.5,2.1][Math.floor(n()*6)]??1,P=Math.max(t*.1,t*.8-y*.75),h=Array.from({length:8},()=>({x:c(n,e*.04,e*.96),y:c(n,t*.05,Math.min(t*.72,P))})),k=E=>u.reduce((M,G)=>Math.min(M,Math.hypot(G.cx-E.x,G.cy-E.y)-(G.width+y)*.45),Number.POSITIVE_INFINITY),g=h.reduce((E,M)=>k(M)>k(E)?M:E);u.push({cx:g.x,cy:g.y,width:y*Math.sqrt(v),height:y/Math.sqrt(v),depth:c(n,i.depth[0],i.depth[1]),axis:we(n),spin:c(n,.025,.07)*(n()<.5?-1:1),angle:n()*Math.PI*2,tiltAxis:we(n),tilt:c(n,.35,1.05),driftX:c(n,8,26),driftY:c(n,6,18),driftSpeed:c(n,.05,.12),phase:n()*Math.PI*2})}}return u}function Le(e,t,r){let n=e.angle+e.spin*t,o=e.cx+e.driftX*Math.sin(t*e.driftSpeed+e.phase)+r.x,u=e.cy+e.driftY*Math.sin(t*e.driftSpeed*.83+e.phase*1.7)+r.y,i=h=>Te(Te(h,e.tiltAxis,e.tilt),e.axis,n),s=e.width/2,l=e.height/2,y=[[-s,-l,0],[s,-l,0],[s,l,0],[-s,l,0]].map(h=>{let[k,g,E]=i(h),M=ie/Math.max(ie*.25,ie+E);return[o+k*M,u+g*M]}),v=i([0,0,1]),P=Math.abs(v[0]*se[0]+v[1]*se[1]+v[2]*se[2]);return{corners:y,glint:P**10,size:Math.max(e.width,e.height),depth:e.depth}}var Q={x:0,y:0},We=e=>Math.min(1,Math.max(-1,e));function Ie(e,t,r){return!e||!(t.width>0&&t.height>0)?{x:.18*Math.sin(r*.05),y:.1*Math.sin(r*.037+1.3)}:{x:We(e.x/t.width*2-1),y:We(e.y/t.height*2-1)}}function Ne(e,t,r,n){if(!(r>0))return e;let o=1-Math.exp(-r/Math.max(1,n));return{x:e.x+(t.x-e.x)*o,y:e.y+(t.y-e.y)*o}}function Be(e,t){return Math.min(64,Math.max(10,.026*Math.hypot(e,t)))}function X(e,t,r){return{x:-e.x*t*r,y:-e.y*t*r}}var De={far:{depth:.1,perMegapixel:1100,radius:[.5,.85],brightness:[.55,1.3]},mid:{depth:.28,perMegapixel:260,radius:[.75,1.2],brightness:[.75,1.5]},near:{depth:.5,perMegapixel:34,radius:[1.1,1.8],brightness:[1.2,2.1]}},B={centerX:.58,centerY:.3,angleDeg:-28,width:.11};function Lt(e,t,r,n){let o=Math.max(r,n);if(!(o>0))return 0;let u=(e-r*B.centerX)/o,i=(t-n*B.centerY)/o,s=B.angleDeg*Math.PI/180,l=-Math.sin(s)*u+Math.cos(s)*i;return Math.exp(-((l/B.width)**2))}function Wt(e,t){if(!(t>0))return 1;let r=e/(t*.88);return r<=.62?1:r>=1.05?0:1-(r-.62)/.43}var It={far:2.5,mid:.8,near:0},Ge=6e3;function Nt(e,t,r,n){let o=De[t],u=e()**2.6,i=e();return{x:r,y:n,radius:c(e,o.radius[0],o.radius[1])*(.85+.35*u),brightness:o.brightness[0]+(o.brightness[1]-o.brightness[0])*u,depth:o.depth*c(e,.85,1.15),layer:t,twinkleSpeed:c(e,.6,t==="far"?1.6:2.8),twinklePhase:e()*Math.PI*2,twinkle:t==="far"?c(e,.1,.35):c(e,.2,.6),temperature:i<.68?c(e,-.15,.15):i<.88?c(e,.4,1):-c(e,.5,1),spikes:t==="near"&&u>.55}}function Ue(e){let{width:t,height:r,margin:n,density:o,seed:u}=e;if(!(t>0&&r>0)||!(o>0))return[];let i=(t+n*2)*(r+n*2);return["far","mid","near"].flatMap((s,l)=>{let y=N(u+l*7919),v=Math.min(Ge,Math.round(i/1e6*De[s].perMegapixel*o)),P=It[s],h=Math.ceil(v*(1+P));return Array.from({length:h},()=>{let k=c(y,-n,t+n),g=c(y,-n,r+n),E=(1+P*Lt(k,g,t,r))/(1+P)*Wt(g,r);return y()<E?Nt(y,s,k,g):null}).filter(k=>k!==null).slice(0,Ge)})}function Oe(e,t,r){let n=e.createShader(t);if(!n)throw new Error("\u30B7\u30A7\u30FC\u30C0\u30FC\u3092\u4F5C\u308C\u307E\u305B\u3093\u3067\u3057\u305F");if(e.shaderSource(n,r),e.compileShader(n),!e.getShaderParameter(n,e.COMPILE_STATUS)&&!e.isContextLost())throw new Error(`\u30B7\u30A7\u30FC\u30C0\u30FC\u306E\u30B3\u30F3\u30D1\u30A4\u30EB\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${e.getShaderInfoLog(n)??""}`);return n}function H(e,t,r,n){let o=e.createProgram();if(!o)throw new Error("\u30D7\u30ED\u30B0\u30E9\u30E0\u3092\u4F5C\u308C\u307E\u305B\u3093\u3067\u3057\u305F");let u=Oe(e,e.VERTEX_SHADER,t),i=Oe(e,e.FRAGMENT_SHADER,r);if(e.attachShader(o,u),e.attachShader(o,i),e.linkProgram(o),e.deleteShader(u),e.deleteShader(i),!e.getProgramParameter(o,e.LINK_STATUS)&&!e.isContextLost())throw new Error(`\u30B7\u30A7\u30FC\u30C0\u30FC\u306E\u30EA\u30F3\u30AF\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${e.getProgramInfoLog(o)??""}`);return{program:o,uniforms:Object.fromEntries(n.map(s=>[s,e.getUniformLocation(o,s)]))}}function Z(e,t,r,n){let o=r.reduce((u,[,i])=>u+i,0)*4;return e.bindBuffer(e.ARRAY_BUFFER,t),r.reduce((u,[i,s])=>(e.enableVertexAttribArray(i),e.vertexAttribPointer(i,s,e.FLOAT,!1,o,u),e.vertexAttribDivisor(i,n),u+s*4),0),o/4}var Ve=new Float32Array([-1,-1,1,-1,-1,1,1,1]),ze=new Float32Array([0,-1,1,-1,0,1,1,1]);function j(e){let t={data:new Float32Array(e),length:0,push(...r){t.length+r.length>t.data.length||(t.data.set(r,t.length),t.length+=r.length)},reset(){t.length=0}};return t}var J=`
uniform vec2 uCss;
vec4 toClip(vec2 p) {
    return vec4(p.x / uCss.x * 2.0 - 1.0, 1.0 - p.y / uCss.y * 2.0, 0.0, 1.0);
}`,Bt=`
float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
}
float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 6; i++) {
        v += a * noise(p);
        p = m * p;
        a *= 0.5;
    }
    return v;
}`,ue=`#version 300 es
${J}
out vec2 vCss;
void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    vCss = vec2((p.x * 0.5 + 0.5) * uCss.x, (0.5 - p.y * 0.5) * uCss.y);
    gl_Position = vec4(p, 0.0, 1.0);
}`,Ye=`#version 300 es
precision highp float;
uniform vec2 uCss;
uniform vec2 uBakeSize;
uniform vec4 uSkyRect;
uniform float uHorizon;
uniform vec3 uSky0;
uniform vec3 uSky1;
uniform vec3 uSky2;
uniform vec3 uSky3;
uniform vec3 uGlow;
uniform vec3 uMilky;
uniform vec3 uMilkyCore;
uniform float uMilkyStrength;
uniform vec3 uNebulaA;
uniform vec3 uNebulaB;
uniform vec4 uBand;
uniform float uSeed;
out vec4 outColor;
${Bt}
void main() {
    vec2 uv = gl_FragCoord.xy / uBakeSize;
    vec2 pos = uSkyRect.xy + vec2(uv.x, 1.0 - uv.y) * uSkyRect.zw;
    float s = max(uCss.x, uCss.y);
    float t = clamp(pos.y / uHorizon, 0.0, 1.0);

    vec3 c = mix(uSky0, uSky1, smoothstep(0.0, 0.5, t));
    c = mix(c, uSky2, smoothstep(0.35, 0.82, t));
    c = mix(c, uSky3, smoothstep(0.72, 1.0, t));

    // \u5730\u5E73\u7DDA\u306E\u5411\u3053\u3046\u306E\u660E\u304B\u308A\u3002\u7247\u5074\u3092\u5F37\u304F\u3057\u3066\u3001\u7A7A\u306B\u5411\u304D\u3092\u4ED8\u3051\u308B
    float gy = max(uHorizon - pos.y, 0.0) / (uCss.y * 0.16);
    float glow = exp(-gy * gy * 1.4) + 0.25 * exp(-gy * 0.9);
    float side = exp(-pow((pos.x - uCss.x * 0.32) / (uCss.x * 0.6), 2.0));
    c += uGlow * glow * (0.2 + 0.5 * side) * 0.55;

    // \u5929\u306E\u5DDD: \u5E2F\u306B\u6CBF\u3063\u305F\u96F2\u30FB\u7D30\u304B\u3044\u7C92\u30FB\u4E2D\u592E\u306E\u6697\u3044\u7B4B
    vec2 q = (pos - vec2(uCss.x * uBand.x, uCss.y * uBand.y)) / s;
    float ang = radians(uBand.z);
    vec2 r = vec2(cos(ang) * q.x + sin(ang) * q.y, -sin(ang) * q.x + cos(ang) * q.y);
    float warp = (fbm(r * 3.0 + uSeed) - 0.5) * 0.07;
    float across = r.y + warp + 0.025 * sin(r.x * 4.0 + uSeed);
    float band = exp(-pow(across / uBand.w, 2.0));
    float clouds = fbm(vec2(r.x * 5.0, across * 12.0) + uSeed * 1.7);
    float grain = fbm(pos / s * 42.0 + uSeed * 3.1);
    float lane = exp(-pow((across - 0.01 * sin(r.x * 6.0 + uSeed)) / (uBand.w * 0.18), 2.0));
    float dust = lane * smoothstep(0.35, 0.75, fbm(vec2(r.x * 9.0, across * 26.0) + uSeed * 2.3));
    float core = exp(-pow((r.x + 0.1) / 0.32, 2.0));
    float milky = band * (0.3 + 1.2 * clouds * clouds) * (0.6 + 0.8 * grain * grain);
    milky *= 1.0 - 0.55 * dust;
    milky *= 1.0 - smoothstep(0.62, 1.0, t);
    c += mix(uMilky, uMilkyCore, core * 0.85) * milky * uMilkyStrength;

    // \u6DE1\u3044\u661F\u96F2\u306E\u8272\u3080\u3089
    float n1 = exp(-pow(length((pos - vec2(uCss.x * 0.2, uCss.y * 0.22)) / (s * 0.28)), 2.0));
    float n2 = exp(-pow(length((pos - vec2(uCss.x * 0.86, uCss.y * 0.5)) / (s * 0.24)), 2.0));
    c += uNebulaA * n1 * fbm(pos / s * 3.5 + uSeed + 7.0) * 0.22;
    c += uNebulaB * n2 * fbm(pos / s * 4.0 + uSeed + 13.0) * 0.18;

    vec2 sv = pos / uCss - 0.5;
    c *= 1.0 - 0.28 * dot(sv, sv) * 1.6;
    outColor = vec4(c, 1.0);
}`,He=`#version 300 es
precision highp float;
uniform sampler2D uSky;
uniform vec4 uSkyRect;
uniform vec2 uOffset;
in vec2 vCss;
out vec4 outColor;
float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
void main() {
    vec2 uv = (vCss - uOffset - uSkyRect.xy) / uSkyRect.zw;
    vec3 c = texture(uSky, vec2(uv.x, 1.0 - uv.y)).rgb;
    c += (hash(gl_FragCoord.xy) - 0.5) * (1.5 / 255.0);
    outColor = vec4(c, 1.0);
}`,Ke=`#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aCenter;
layout(location = 2) in float aRadius;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aParams;
layout(location = 5) in float aKind;
${J}
uniform float uPixelRatio;
uniform float uTime;
uniform vec2 uParallax;
out vec2 vLocal;
out vec3 vColor;
out float vKind;
out float vExtent;
void main() {
    // 1 \u753B\u7D20\u3088\u308A\u5C0F\u3055\u3044\u661F\u306F\u3061\u3089\u3064\u304F\u306E\u3067\u3001\u5927\u304D\u3055\u3092 0.75 \u753B\u7D20\u307E\u3067\u4E0A\u3052\u3001\u305D\u306E\u5206\u3060\u3051\u6697\u304F\u3059\u308B\uFF08\u5149\u306E\u91CF\u306F\u540C\u3058\uFF09
    float minRadius = 0.75 / uPixelRatio;
    float radius = max(aRadius, minRadius);
    float energy = aRadius / radius;
    float wave = 0.5 + 0.5 * sin(uTime * aParams.y + aParams.z);
    float flicker = 0.5 + 0.5 * sin(uTime * aParams.y * 2.7 + aParams.z * 1.3);
    float brightness = aColor.a * (1.0 - aParams.w + aParams.w * (0.65 * wave + 0.35 * flicker));
    float extent = aKind < 0.5 ? 5.0 : aKind < 1.5 ? 10.0 : aKind < 2.5 ? 1.06 : 4.0;
    vec2 center = aCenter + uParallax * aParams.x;
    vLocal = aCorner * extent;
    vColor = aColor.rgb * brightness * energy;
    vKind = aKind;
    vExtent = extent;
    gl_Position = toClip(center + aCorner * radius * extent);
}`,Xe=`#version 300 es
precision highp float;
in vec2 vLocal;
in vec3 vColor;
in float vKind;
in float vExtent;
out vec4 outColor;
void main() {
    float r = length(vLocal);
    float i;
    if (vKind > 1.5 && vKind < 2.5) {
        // \u307C\u3084\u3051\u305F\u5149: \u4E2D\u307B\u3069\u304C\u660E\u308B\u304F\u3001\u7E01\u3078\u67D4\u3089\u304B\u304F\u6D88\u3048\u308B\uFF08\u30B7\u30E3\u30DC\u30F3\u7389\u306B\u898B\u3048\u306A\u3044\u3088\u3046\u3001\u8F2A\u90ED\u306F\u4ED8\u3051\u306A\u3044\uFF09
        i = (exp(-r * r * 3.2) + 0.35 * exp(-r * r * 12.0)) * (1.0 - smoothstep(0.8, 1.0, r));
    } else {
        float core = exp(-r * r * 2.2);
        float halo = exp(-r * 1.25) * (vKind > 2.5 ? 0.3 : 0.14);
        i = core + halo;
        if (vKind > 0.5 && vKind < 1.5) {
            vec2 a = abs(vLocal);
            i += (exp(-a.y * 4.0) * exp(-a.x * 0.45) + exp(-a.x * 4.0) * exp(-a.y * 0.45)) * 0.32;
        }
        i *= 1.0 - smoothstep(vExtent * 0.65, vExtent, r);
    }
    outColor = vec4(vColor * i, 0.0);
}`,$e=`#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec2 aA;
layout(location = 2) in vec2 aB;
layout(location = 3) in float aWidth;
layout(location = 4) in float aGlow;
layout(location = 5) in vec4 aColorA;
layout(location = 6) in vec4 aColorB;
${J}
uniform float uPixelRatio;
out vec2 vP;
flat out vec2 vA;
flat out vec2 vB;
flat out float vHalfWidth;
flat out float vGlow;
flat out vec4 vColorA;
flat out vec4 vColorB;
void main() {
    vec2 d = aB - aA;
    float len = length(d);
    vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
    vec2 n = vec2(-dir.y, dir.x);
    // 1 \u753B\u7D20\u3088\u308A\u7D30\u3044\u7DDA\u306F 1 \u753B\u7D20\u3067\u63CF\u304D\u3001\u305D\u306E\u5206\u3060\u3051\u8584\u304F\u3059\u308B
    float halfWidth = max(aWidth * 0.5, 0.5 / uPixelRatio);
    float thin = min(1.0, aWidth * 0.5 / halfWidth);
    float extent = halfWidth + aGlow * 2.5 + 1.0 / uPixelRatio;
    vec2 p = mix(aA, aB, aCorner.x) + dir * (aCorner.x * 2.0 - 1.0) * extent + n * aCorner.y * extent;
    vP = p;
    vA = aA;
    vB = aB;
    vHalfWidth = halfWidth;
    vGlow = aGlow;
    vColorA = vec4(aColorA.rgb, aColorA.a * thin);
    vColorB = vec4(aColorB.rgb, aColorB.a * thin);
    gl_Position = toClip(p);
}`,qe=`#version 300 es
precision highp float;
uniform float uPixelRatio;
in vec2 vP;
flat in vec2 vA;
flat in vec2 vB;
flat in float vHalfWidth;
flat in float vGlow;
flat in vec4 vColorA;
flat in vec4 vColorB;
out vec4 outColor;
void main() {
    vec2 pa = vP - vA;
    vec2 ba = vB - vA;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    float d = length(pa - ba * h);
    float aa = 0.5 / uPixelRatio;
    float coverage = 1.0 - smoothstep(vHalfWidth - aa, vHalfWidth + aa, d);
    float glow = vGlow > 0.0 ? exp(-(d * d) / (vGlow * vGlow)) * 0.4 : 0.0;
    vec4 c = mix(vColorA, vColorB, h);
    outColor = vec4(c.rgb * c.a * (coverage + glow), 0.0);
}`,Qe=`#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aColor;
layout(location = 2) in float aEdge;
${J}
uniform vec2 uOffset;
out vec4 vColor;
out float vEdge;
void main() {
    vColor = aColor;
    vEdge = aEdge;
    gl_Position = toClip(aPos + uOffset);
}`,Ze=`#version 300 es
precision highp float;
uniform vec4 uRim;
in vec4 vColor;
in float vEdge;
out vec4 outColor;
void main() {
    float w = max(fwidth(vEdge), 1e-4);
    float coverage = clamp(vEdge / w + 0.5, 0.0, 1.0);
    // \u7E01\u306B\u7A7A\u306E\u660E\u304B\u308A\u304C\u56DE\u308A\u8FBC\u3080\uFF08\u4E18\u306E\u7A1C\u7DDA\u3092\u7D30\u304F\u5149\u3089\u305B\u308B\uFF09
    vec3 rim = uRim.rgb * uRim.a * exp(-max(vEdge, 0.0) / 1.6);
    outColor = vec4(vColor.rgb + rim * vColor.a, vColor.a) * coverage;
}`;var tt=.05,Gt=.2,Dt=.88,Ut=900,Ot=350,ee=12,Vt=1024,zt=1024,Yt=256,je=14,Je=7,et=[[1,2],[2,1],[3,4],[4,4],[5,1]],Ht=[[1,2],[2,2],[3,1],[4,1],[5,4],[6,4]],Kt=[[0,2],[1,4],[2,1]],le=(e,t,r)=>[e[0]+(t[0]-e[0])*r,e[1]+(t[1]-e[1])*r,e[2]+(t[2]-e[2])*r];function Xt(e,t){return e.temperature>=0?le(t.starWhite,t.starWarm,e.temperature):le(t.starWhite,t.starCool,-e.temperature)}function $t(e,t,r,n){let o=Be(e,t),u=Math.ceil(o*.6)+4,i=Ue({width:e,height:t,margin:u,density:r.density,seed:n}),s=i.filter(y=>y.layer!=="far"&&y.brightness>.6),l=Math.ceil(o*tt)+2;return{key:nt(e,t,r),cssWidth:e,cssHeight:t,shift:o,stars:i,linkStars:s,links:ve(s,Math.max(70,Math.min(120,Math.min(e,t)*.11)),2),panels:Fe(e,t,n),bokeh:xe(e,t,n),hills:ke(e,t,Math.ceil(o)+4,n),skyRect:[-l,-l,e+l*2,t+l*2]}}var nt=(e,t,r)=>`${Math.round(e)}x${Math.round(t)}:${r.density}`;function rt(e,t){let r=H(e,ue,Ye,["uCss","uBakeSize","uSkyRect","uHorizon","uSky0","uSky1","uSky2","uSky3","uGlow","uMilky","uMilkyCore","uMilkyStrength","uNebulaA","uNebulaB","uBand","uSeed"]),n=H(e,ue,He,["uCss","uSky","uSkyRect","uOffset"]),o=H(e,Ke,Xe,["uCss","uPixelRatio","uTime","uParallax"]),u=H(e,$e,qe,["uCss","uPixelRatio"]),i=H(e,Qe,Ze,["uCss","uOffset","uRim"]),s=()=>{let a=e.createBuffer();if(!a)throw new Error("\u30D0\u30C3\u30D5\u30A1\u3092\u4F5C\u308C\u307E\u305B\u3093\u3067\u3057\u305F");return a},l=()=>{let a=e.createVertexArray();if(!a)throw new Error("\u9802\u70B9\u914D\u5217\u3092\u4F5C\u308C\u307E\u305B\u3093\u3067\u3057\u305F");return a},y=s();e.bindBuffer(e.ARRAY_BUFFER,y),e.bufferData(e.ARRAY_BUFFER,Ve,e.STATIC_DRAW);let v=s();e.bindBuffer(e.ARRAY_BUFFER,v),e.bufferData(e.ARRAY_BUFFER,ze,e.STATIC_DRAW);let P=(a,f)=>{e.bindBuffer(e.ARRAY_BUFFER,a),e.bufferData(e.ARRAY_BUFFER,f*4,e.DYNAMIC_DRAW)},h=(a,f,x=0)=>{let b=l(),w=s();return x>0&&P(w,x),e.bindVertexArray(b),Z(e,a,[[0,2]],0),Z(e,w,f,1),e.bindVertexArray(null),{vao:b,data:w}},k=(a=0)=>{let f=l(),x=s();return a>0&&P(x,a),e.bindVertexArray(f),Z(e,x,Kt,0),e.bindVertexArray(null),{vao:f,data:x}},g=j(Vt*ee),E=j(zt*je),M=j(Yt*6*Je),G=h(y,et),V=h(y,et,g.data.length),me=h(v,Ht,E.data.length),fe=k(),de=k(M.data.length),ye=l(),q=e.createTexture(),be=e.createFramebuffer();if(!q||!be)throw new Error("\u7A7A\u306E\u30C6\u30AF\u30B9\u30C1\u30E3\u3092\u4F5C\u308C\u307E\u305B\u3093\u3067\u3057\u305F");let he=Math.min(4096,e.getParameter(e.MAX_TEXTURE_SIZE)),R={scene:null,starCount:0,starsPaletteWeight:Number.NaN,hillRanges:[],bakedKey:"",parallax:Q,lineStrength:0},lt=(a,f)=>{let x=new Float32Array(a.stars.length*ee);a.stars.forEach((b,w)=>{let[C,p,S]=Xt(b,f);x.set([b.x,b.y,b.radius,C,p,S,b.brightness*f.starVisibility**(2-Math.min(1,b.brightness)),b.depth,b.twinkleSpeed,b.twinklePhase,b.twinkle,b.spikes?1:0],w*ee)}),e.bindBuffer(e.ARRAY_BUFFER,G.data),e.bufferData(e.ARRAY_BUFFER,x,e.STATIC_DRAW),R.starCount=a.stars.length},ct=(a,f)=>{let x=a.cssHeight+a.shift+8,b=[[le(f.hillFar[0],f.sky[3],.2),f.hillFar[1]],[f.hillNear[0],f.hillNear[1]]],w=a.hills.map((C,p)=>{let[S,d]=b[p]??b[1];return C.xs.flatMap((_,T)=>{let F=C.tops[T]??x;return[_,F-1.5,S[0],S[1],S[2],1,-1.5,_,x,d[0],d[1],d[2],1,x-F]})});e.bindBuffer(e.ARRAY_BUFFER,fe.data),e.bufferData(e.ARRAY_BUFFER,new Float32Array(w.flat()),e.STATIC_DRAW),R.hillRanges=a.hills.map((C,p)=>({start:a.hills.slice(0,p).reduce((S,d)=>S+d.xs.length*2,0),count:C.xs.length*2,depth:C.depth}))},mt=(a,f,x)=>{let[,,b,w]=a.skyRect,C=Math.min(1,x.pixelRatio)*.6,p=Math.max(1,Math.min(he,Math.round(b*C))),S=Math.max(1,Math.min(he,Math.round(w*C)));e.bindTexture(e.TEXTURE_2D,q),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,p,S,0,e.RGBA,e.UNSIGNED_BYTE,null),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),e.bindFramebuffer(e.FRAMEBUFFER,be),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,q,0),e.viewport(0,0,p,S),e.disable(e.BLEND),e.useProgram(r.program);let d=r.uniforms;e.uniform2f(d.uCss??null,a.cssWidth,a.cssHeight),e.uniform2f(d.uBakeSize??null,p,S),e.uniform4f(d.uSkyRect??null,...a.skyRect),e.uniform1f(d.uHorizon??null,a.cssHeight*Dt),e.uniform3f(d.uSky0??null,...f.sky[0]),e.uniform3f(d.uSky1??null,...f.sky[1]),e.uniform3f(d.uSky2??null,...f.sky[2]),e.uniform3f(d.uSky3??null,...f.sky[3]),e.uniform3f(d.uGlow??null,...f.horizonGlow),e.uniform3f(d.uMilky??null,...f.milkyWay),e.uniform3f(d.uMilkyCore??null,...f.milkyWayCore),e.uniform1f(d.uMilkyStrength??null,f.milkyWayStrength),e.uniform3f(d.uNebulaA??null,...f.nebula[0]),e.uniform3f(d.uNebulaB??null,...f.nebula[1]),e.uniform4f(d.uBand??null,B.centerX,B.centerY,B.angleDeg,B.width),e.uniform1f(d.uSeed??null,t%997/97),e.bindVertexArray(ye),e.drawArrays(e.TRIANGLES,0,3),e.bindFramebuffer(e.FRAMEBUFFER,null)},ft=(a,f)=>{let x=nt(a.cssWidth,a.cssHeight,a.settings),b=R.scene&&R.scene.key===x?R.scene:$t(a.cssWidth,a.cssHeight,a.settings,t);(b!==R.scene||R.starsPaletteWeight!==a.paletteWeight)&&(lt(b,f),ct(b,f),R.starsPaletteWeight=a.paletteWeight);let C=`${x}:${a.paletteWeight}:${Math.min(1,a.pixelRatio)}`;return C!==R.bakedKey&&(mt(b,f,a),R.bakedKey=C),R.scene=b,b},dt=(a,f,x,b)=>{g.reset(),E.reset(),M.reset();let w=p=>X(R.parallax,p,a.shift);for(let p of a.bokeh){let S=Se(p,b),d=w(p.depth),[_,T,F]=f.bokeh[p.tone];g.push(S.x+d.x,S.y+d.y,p.radius,_,T,F,p.brightness,0,0,0,0,2)}if(x.settings.glass){let[p,S,d]=f.glassEdge,[_,T,F]=f.glassFill;for(let W of a.panels){let A=Le(W,b,w(W.depth)),L=Math.min(1,Math.max(0,(A.size-16)/180)),I=.75+.8*A.glint,U=(.5+.4*L)*I,ne=A.corners;ne.forEach(([D,K],re)=>{let[z,pt]=ne[(re+1)%4]??[D,K];E.push(D,K,z,pt,.75+.55*L,1+1.6*L,p,S,d,U,p,S,d,U),g.push(D,K,1+.6*L,p,S,d,.9*I,0,0,0,0,3)});let yt=(.03+.08*A.glint)*(.55+.45*L),bt=[1.8,1,.45,1],ht=D=>{let[K,re]=ne[D]??[0,0],z=yt*(bt[D]??1);M.push(K,re,_*z,T*z,F*z,z*.35,1e4)};for(let D of[0,1,2,0,2,3])ht(D)}}let C=x.pointer;if(C&&R.lineStrength>.01){let p=Math.max(110,Math.min(230,Math.min(a.cssWidth,a.cssHeight)*.17)),S=a.linkStars.map(A=>{let L=w(A.depth);return{x:A.x+L.x,y:A.y+L.y}}),d=Re(S,a.links,C,p,Q),[_,T,F]=f.line,W=new Map;for(let A of d){let L=S[A.a],I=S[A.b];if(!L||!I)continue;let U=A.strength*R.lineStrength;E.push(L.x,L.y,I.x,I.y,.6,1.2,_,T,F,.42*U,_,T,F,.42*U),W.set(A.a,Math.max(W.get(A.a)??0,U)),W.set(A.b,Math.max(W.get(A.b)??0,U))}for(let[A,L]of W){let I=S[A];I&&g.push(I.x,I.y,1.4,_,T,F,1.3*L,0,0,0,0,3)}}if(x.settings.meteors&&!x.still){let[p,S,d]=f.meteor,_=w(Gt);for(let T of ge(b,a.cssWidth,a.cssHeight,t)){let[F,W]=[T.head[0]+_.x,T.head[1]+_.y],[A,L]=[T.tail[0]+_.x,T.tail[1]+_.y];E.push(A,L,F,W,1.4,2.2,p,S,d,0,p,S,d,.95*T.alpha),g.push(F,W,1.3,p,S,d,1.4*T.alpha,0,0,0,0,0)}}},te=(a,f)=>{e.bindBuffer(e.ARRAY_BUFFER,a),e.bufferSubData(e.ARRAY_BUFFER,0,f.data,0,f.length)};return{render(a){if(e.isContextLost()||!(a.cssWidth>0&&a.cssHeight>0))return;let f=Pe(a.paletteWeight),x=ft(a,f),b=a.elapsedMs/1e3;R.parallax=a.still?Q:Ne(R.parallax,Ie(a.pointer,{width:a.cssWidth,height:a.cssHeight},b),a.deltaMs,Ut);let w=!a.still&&a.pointer?1:0;R.lineStrength=a.still?0:R.lineStrength+(w-R.lineStrength)*(1-Math.exp(-Math.max(0,a.deltaMs)/Ot)),dt(x,f,a,b),e.viewport(0,0,a.width,a.height),e.disable(e.BLEND),e.bindVertexArray(ye),e.useProgram(n.program);let C=X(R.parallax,tt,x.shift);e.uniform2f(n.uniforms.uCss??null,a.cssWidth,a.cssHeight),e.uniform4f(n.uniforms.uSkyRect??null,...x.skyRect),e.uniform2f(n.uniforms.uOffset??null,C.x,C.y),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,q),e.uniform1i(n.uniforms.uSky??null,0),e.drawArrays(e.TRIANGLES,0,3),e.enable(e.BLEND),e.blendFunc(e.ONE,e.ONE_MINUS_SRC_ALPHA),e.useProgram(o.program),e.uniform2f(o.uniforms.uCss??null,a.cssWidth,a.cssHeight),e.uniform1f(o.uniforms.uPixelRatio??null,a.pixelRatio),e.uniform1f(o.uniforms.uTime??null,b);let p=X(R.parallax,1,x.shift);if(e.uniform2f(o.uniforms.uParallax??null,p.x,p.y),e.bindVertexArray(G.vao),e.drawArraysInstanced(e.TRIANGLE_STRIP,0,4,R.starCount),M.length>0&&(te(de.data,M),e.useProgram(i.program),e.uniform2f(i.uniforms.uCss??null,a.cssWidth,a.cssHeight),e.uniform2f(i.uniforms.uOffset??null,0,0),e.uniform4f(i.uniforms.uRim??null,0,0,0,0),e.bindVertexArray(de.vao),e.drawArrays(e.TRIANGLES,0,M.length/Je)),g.length>0&&(te(V.data,g),e.useProgram(o.program),e.uniform2f(o.uniforms.uParallax??null,0,0),e.bindVertexArray(V.vao),e.drawArraysInstanced(e.TRIANGLE_STRIP,0,4,g.length/ee)),E.length>0&&(te(me.data,E),e.useProgram(u.program),e.uniform2f(u.uniforms.uCss??null,a.cssWidth,a.cssHeight),e.uniform1f(u.uniforms.uPixelRatio??null,a.pixelRatio),e.bindVertexArray(me.vao),e.drawArraysInstanced(e.TRIANGLE_STRIP,0,4,E.length/je)),a.settings.horizon&&R.hillRanges.length>0){e.useProgram(i.program),e.uniform2f(i.uniforms.uCss??null,a.cssWidth,a.cssHeight),e.bindVertexArray(fe.vao);let[S,d,_]=f.horizonGlow;for(let[T,F]of R.hillRanges.entries()){let W=X(R.parallax,F.depth,x.shift);e.uniform2f(i.uniforms.uOffset??null,W.x,W.y),e.uniform4f(i.uniforms.uRim??null,S,d,_,T===0?.35:.12),e.drawArrays(e.TRIANGLE_STRIP,F.start,F.count)}}e.bindVertexArray(null)}}}var ot={min:.2,max:2},O={palette:"auto",density:1,glass:!0,meteors:!0,horizon:!0},ce=(e,t)=>typeof e=="boolean"?e:t;function at(e){let t=typeof e=="object"&&e!==null?e:{},r=Ae.find(o=>o===t.palette)??O.palette,n=typeof t.density=="number"&&Number.isFinite(t.density)?Math.min(ot.max,Math.max(ot.min,t.density)):O.density;return{palette:r,density:n,glass:ce(t.glass,O.glass),meteors:ce(t.meteors,O.meteors),horizon:ce(t.horizon,O.horizon)}}function it(e,t){return e.palette===t.palette&&e.density===t.density&&e.glass===t.glass&&e.meteors===t.meteors&&e.horizon===t.horizon}var qt={thumbnail:"previews/starry.svg",description:"\u661F\u7A7A\u306E\u80CC\u666F\u3002\u30EF\u30FC\u30EB\u30C9\u306E\u5F8C\u308D\uFF08\u5965\u306E\u5C64\uFF09\u306B\u753B\u9762\u3044\u3063\u3071\u3044\u306B\u63CF\u304F\u3002\u30AB\u30FC\u30BD\u30EB\u3067\u5965\u884C\u304D\u304C\u52D5\u304D\u3001\u30AC\u30E9\u30B9\u306E\u677F\u304C\u6F02\u3044\u3001\u30AB\u30FC\u30BD\u30EB\u306E\u8FD1\u304F\u306E\u661F\u304C\u661F\u5EA7\u306E\u7DDA\u3067\u3064\u306A\u304C\u308B\u3002\u3068\u304D\u3069\u304D\u6D41\u308C\u661F\u3002",watchEntityTypes:["sky:starry"],watchScope:"entity",defaultTransform:{x:0,y:0,w:1600,h:900},overlay:"backdrop",capabilities:["scene:read","surface:draw"],dataFields:{palette:{type:"enum",default:"auto",options:["auto","night","dusk"],label:"\u8272",help:"auto \u306F\u898B\u3066\u3044\u308B\u4EBA\u306E\u6642\u523B\u3067\u6C7A\u307E\u308B\uFF0816\u301C19 \u6642\u306F\u5915\u66AE\u308C\u3001\u307B\u304B\u306F\u591C\u3002\u5883\u76EE\u306F\u3086\u3063\u304F\u308A\u6DF7\u3056\u308B\uFF09"},density:{type:"number",default:1,min:.2,max:2,step:.1,label:"\u661F\u306E\u591A\u3055"},glass:{type:"boolean",default:!0,label:"\u30AC\u30E9\u30B9\u306E\u677F"},meteors:{type:"boolean",default:!0,label:"\u6D41\u308C\u661F"},horizon:{type:"boolean",default:!0,label:"\u5730\u5E73\u7DDA\u306E\u4E18",help:"\u624B\u524D\u306E\u666F\u8272\u3092\u81EA\u5206\u3067\u7F6E\u304F\u3068\u304D\u306F\u5916\u3059"}}},$={current:O},st={surface:null};function Qt(e){return Array.from(e).reduce((t,r)=>Math.imul(t^(r.codePointAt(0)??0),16777619)>>>0,2166136261)}var Zt=()=>{let e=new Date;return e.getHours()+e.getMinutes()/60};function ut(e){let t=at(e);it(t,$.current)||($.current=t,st.surface?.requestFrame())}function jt(e,t){let r=Y.night.sky,n=e.createLinearGradient(0,0,0,t.height);r.forEach(([o,u,i],s)=>{n.addColorStop(s/(r.length-1),`rgb(${o*255}, ${u*255}, ${i*255})`)}),e.fillStyle=n,e.fillRect(0,0,t.width,t.height)}function Jt(e,t,r){let n={current:null,reported:!1},o=()=>{if(t.isContextLost())return null;try{return rt(t,r)}catch(u){return!t.isContextLost()&&!n.reported&&(n.reported=!0,Ubi.log(`\u661F\u7A7A\u306E\u63CF\u753B\u3092\u6E96\u5099\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F: ${String(u)}`,"error")),null}};e.canvas.addEventListener("webglcontextlost",u=>{u.preventDefault(),n.current=null}),e.canvas.addEventListener("webglcontextrestored",()=>{n.current=o(),e.requestFrame()}),n.current=o(),e.onFrame(u=>{n.current?.render({...u,settings:$.current,paletteWeight:Ce($.current.palette,Zt())})})}async function en(){if(!(Ubi.runtime?.supports("surface")??!1)){Ubi.log("\u3053\u306E Host \u306F\u63CF\u304F\u9762\uFF08Ubi.surface\uFF09\u306B\u5BFE\u5FDC\u3057\u3066\u3044\u306A\u3044\u306E\u3067\u3001\u661F\u7A7A\u3092\u63CF\u304D\u307E\u305B\u3093","warn");return}let e=Ubi.componentInstanceId;if(e){let o=await Ubi.entity.get(e).catch(()=>null);ut(o?.data)}let t=await Ubi.surface.open();st.surface=t;let r=Qt(Ubi.entityId??e??"sky"),n=t.canvas.getContext("webgl2",{alpha:!1,antialias:!1,depth:!1,stencil:!1,premultipliedAlpha:!0,powerPreference:"low-power"});if(n)Jt(t,n,r);else{Ubi.log("WebGL2 \u304C\u4F7F\u3048\u306A\u3044\u306E\u3067\u3001\u661F\u7A7A\u3092\u30B0\u30E9\u30C7\u30FC\u30B7\u30E7\u30F3\u3060\u3051\u3067\u63CF\u304D\u307E\u3059","warn");let o=t.canvas.getContext("2d");o&&t.onFrame(u=>jt(o,u))}setInterval(()=>{$.current.palette==="auto"&&t.requestFrame()},6e4)}Ubi.registerSystem((e,t,r)=>{for(let n of r){if(n.type!=="entity:sky:starry")continue;let o=n.payload;o&&o.id===Ubi.componentInstanceId&&ut(o.data)}});en().catch(e=>{Ubi.log(`\u661F\u7A7A\u3092\u63CF\u3051\u307E\u305B\u3093\u3067\u3057\u305F: ${String(e)}`,"error")});return gt(tn);})();
