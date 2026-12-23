/* Liquid Gravity - WebGL2 renderer.
 * Passes: fluid splats -> composite (background, walls, liquid, cups) -> fx particles
 * -> bloom (bright pass + blur) -> final (bloom, shockwaves, vignette, grain).
 */
(function (root) {
  'use strict';
  var LG = root.LG = root.LG || {};

  var VS_FULL = '#version 300 es\n' +
    'layout(location=0) in vec2 a_pos; out vec2 v_uv;\n' +
    'void main(){ v_uv = a_pos*0.5+0.5; gl_Position = vec4(a_pos,0.,1.); }';

  var VS_SPLAT = '#version 300 es\n' +
    'layout(location=0) in vec2 a_corner; layout(location=1) in vec4 a_inst;\n' +
    'uniform mat3 u_w2c; uniform float u_size;\n' +
    'out vec2 v_c; flat out int v_type; out float v_speed;\n' +
    'void main(){ vec2 p = a_inst.xy + a_corner*u_size; vec3 c = u_w2c*vec3(p,1.);\n' +
    ' gl_Position = vec4(c.xy,0.,1.); v_c = a_corner; v_type = int(a_inst.z+0.5); v_speed = a_inst.w; }';

  var FS_SPLAT = '#version 300 es\nprecision highp float;\n' +
    'in vec2 v_c; flat in int v_type; in float v_speed; uniform float u_gain; out vec4 o;\n' +
    'void main(){ float r2 = dot(v_c,v_c); if(r2>1.) discard;\n' +
    ' float w = (exp(-r2*3.2) - 0.0408) * u_gain;\n' +
    ' vec4 c = vec4(0.); if(v_type==0) c.r=w; else if(v_type==1) c.g=w; else c.b=w;\n' +
    ' c.a = w*clamp(v_speed*9.-0.25,0.,1.); o = c; }';

  var NOISE = [
    // a hash on whole-number lattice points worked out in integers, so every graphics chip gets the
    // same answer for the same point. The old float hash multiplied small rounding differences up,
    // and on some phones two neighbouring noise cells disagreed about a shared corner, which left
    // hard, stepped edges in the soft aurora bands.
    'float hash(vec2 p){ highp uvec2 v = uvec2(ivec2(floor(p)) + ivec2(1048576)); highp uint h = v.x*0x8da6b343u ^ v.y*0xd8163841u;',
    ' h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u; return float(h >> 8u) * (1.0/16777216.0); }',
    'float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }',
    'float fbm(vec2 p){ float s=0., a=0.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }'
  ].join('\n');

  // Noise is only worked out where it shows: lava swirl where there is lava, water light where there
  // is shallow water, wood flames where wood is hot, wall grain on the walls that use it.
  var FS_COMP = '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
    'in vec2 v_uv; out vec4 o;\n' +
    'uniform sampler2D u_fluid, u_sdf, u_mat, u_heat, u_sky;\n' +
    'uniform mat3 u_s2w; uniform vec2 u_res, u_lvl, u_fluidTexel; uniform float u_time, u_angle, u_scale, u_thresh;\n' +
    'uniform vec3 u_bgA, u_bgB, u_accent, u_wall, u_wallRim;\n' +
    'uniform vec4 u_cupRect[4]; uniform vec4 u_cupCol[4]; uniform vec4 u_cupState[4]; uniform int u_cups;\n' +
    'uniform vec3 u_fc[6]; uniform int u_look;\n' + // u_look 0 dark, 1 light, 2 geek; u_fc: water light/deep, oil light/deep, lava hot/crust
    NOISE + '\n' +
    'vec2 toWorld(vec2 px){ return (u_s2w*vec3(px,1.)).xy; }\n' +
    'float sdfAt(vec2 w){ vec2 uv = w/u_lvl; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return 1.0 + max(max(-uv.x,uv.x-1.),max(-uv.y,uv.y-1.))*u_lvl.x; return texture(u_sdf, uv).r*2.-1.; }\n' +
    'int matAt(vec2 w){ vec2 uv = w/u_lvl; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return 0; return int(texture(u_mat, uv).r*255.+0.5); }\n' +
    // the slowly drifting sky (gradient and aurora) comes from a small texture drawn once a frame
    // (see SKY below); only the twinkling stars are worked out per pixel
    'vec3 background(vec2 px){\n' +
    ' vec3 c = texture(u_sky, vec2(px.x/u_res.x, 1.-px.y/u_res.y)).rgb;\n' +
    ' if(u_look==0){ float stars = step(0.9965, hash(floor(px/2.))) * (0.5+0.5*sin(u_time*2.+hash(floor(px/2.)+3.)*40.));\n' +
    '   c += vec3(stars)*0.35; }\n' +
    ' return c; }\n' +
    'vec2 rotS(vec2 v){ float c=cos(u_angle), s=sin(u_angle); return vec2(c*v.x - s*v.y, s*v.x + c*v.y); }\n' + // world dir -> screen dir
    'void main(){\n' +
    ' vec2 px = vec2(v_uv.x*u_res.x, (1.-v_uv.y)*u_res.y);\n' +
    ' vec2 w = toWorld(px);\n' +
    ' float d = sdfAt(w);\n' +
    ' float dw = fwidth(d) + 1e-4; vec2 wwd = fwidth(w) + 1e-4;\n' +
    ' vec3 bg = background(px);\n' +
    ' if(u_look==2){ vec2 gq = abs(fract(w+0.5)-0.5)/wwd; bg += u_accent*(1.-min(min(gq.x,gq.y),1.))*0.09; }\n' +
    ' float emis = 0.;\n' +
    ' // shadow cast toward screen-down, ambient occlusion\n' +
    ' vec2 sOff = (u_s2w*vec3(0.,1.,0.)).xy; sOff = normalize(sOff)*0.22;\n' +
    ' float ds = sdfAt(w - sOff);\n' +
    ' float shadow = (1.-smoothstep(-0.05,0.25,ds))*0.55;\n' +
    ' float ao = exp(-max(d,0.)*5.)*0.35;\n' +
    ' if(u_look==2){ shadow = 0.; ao = 0.; }\n' +
    ' vec3 col = bg*(1.-shadow)*(1.-ao);\n' +
    ' int mat = matAt(w);\n' +
    ' // drains: swirling void\n' +
    ' if(mat==5 && d>0.){ vec2 cell = fract(w)-0.5; float r=length(cell); float sw = sin(atan(cell.y,cell.x)*3.+r*18.-u_time*4.);\n' +
    '   col = mix(col, vec3(0.02,0.0,0.05), 0.85); col += vec3(0.55,0.2,1.0)*(0.25+0.25*sw)*smoothstep(0.55,0.,r); emis = 0.3; }\n' +
    ' // cups (open): glowing interior hint\n' +
    ' for(int i=0;i<4;i++){ if(i>=u_cups) break; vec4 r = u_cupRect[i];\n' +
    '   if(u_cupState[i].x<0.5 && w.x>r.x && w.y>r.y && w.x<r.z && w.y<r.w){\n' +
    '     float edge = min(min(w.x-r.x, r.z-w.x), min(w.y-r.y, r.w-w.y));\n' +
    '     float pulse = 0.55+0.45*sin(u_time*2.6+float(i));\n' +
    '     float stripes = smoothstep(0.4,0.5,fract((w.x+w.y)*2.5 - u_time*0.35))*0.35;\n' +
    '     col += u_cupCol[i].rgb*(0.10+0.06*pulse+stripes*0.06);\n' +
    '     col += u_cupCol[i].rgb*smoothstep(0.18,0.0,edge)*0.25*pulse; } }\n' +
    ' // ------- walls -------\n' +
    ' if(d < 0.02 && u_look!=2){\n' +
    '   float e = 0.03; vec2 g = vec2(sdfAt(w+vec2(e,0))-sdfAt(w-vec2(e,0)), sdfAt(w+vec2(0,e))-sdfAt(w-vec2(0,e)));\n' +
    '   vec2 n = length(g)>1e-5 ? normalize(g) : vec2(0.,-1.);\n' +
    '   vec2 ns = rotS(n);\n' +
    '   float depth = max(-d, 0.);\n' +
    '   float bevel = 1.-smoothstep(0.0,0.16,depth);\n' +
    '   float light = dot(ns, normalize(vec2(-0.45,-0.9)));\n' +
    '   vec3 base; float rimAmt = 1.0; vec3 rimCol = u_wallRim; float gloss = 0.5;\n' +
    '   float grainN = 0.;\n' +
    '   if(mat==2){ // wood\n' +
    '     grainN = fbm(w*3.1);\n' +
    '     float gr = sin((w.x*0.0 + w.y)*22. + fbm(w*vec2(1.5,6.))*6.)*0.5+0.5;\n' +
    '     base = mix(vec3(0.32,0.17,0.07), vec3(0.62,0.38,0.17), gr*0.6+grainN*0.4);\n' +
    '     vec2 tc = (floor(w)+0.5)/u_lvl; float heat = texture(u_heat, tc).r;\n' +
    '     float fl = heat > 0. ? fbm(w*4.+vec2(0.,-u_time*3.)) : 0.;\n' +
    '     base = mix(base, vec3(0.08,0.03,0.02), heat*0.8);\n' +
    '     base += vec3(1.0,0.38,0.05)*heat*smoothstep(0.3,0.9,fl)*2.2; emis = max(emis, heat*0.9);\n' +
    '     rimCol = vec3(1.0,0.75,0.45); rimAmt = 0.35; gloss = 0.2;\n' +
    '   } else if(mat==3){ // glass\n' +
    '     base = mix(bg, vec3(0.75,0.9,1.0), 0.18) + vec3(0.06);\n' +
    '     rimCol = vec3(0.85,0.97,1.0); rimAmt = 1.4; gloss = 1.0;\n' +
    '     for(int i=0;i<4;i++){ if(i>=u_cups) break; vec4 r = u_cupRect[i];\n' +
    '       vec2 dd = max(max(r.xy - w, w - r.zw), 0.); if(length(dd) < 1.05){ rimCol = mix(rimCol, u_cupCol[i].rgb, 0.75); base += u_cupCol[i].rgb*0.12; } }\n' +
    '   } else if(mat==4){ // stone formed from lava + water\n' +
    '     float sp = vnoise(w*14.);\n' +
    '     grainN = fbm(w*3.1);\n' +
    '     base = mix(vec3(0.16,0.15,0.18), vec3(0.34,0.32,0.36), sp) * (0.8+0.4*grainN);\n' +
    '     rimCol = vec3(0.75,0.7,0.8); rimAmt = 0.45; gloss = 0.3;\n' +
    '   } else if(mat==7){ // ice: frosted, cracked, glows warm as lava melts it\n' +
    '     vec2 tc = (floor(w)+0.5)/u_lvl; float heat = texture(u_heat, tc).r;\n' +
    '     float fr = fbm(w*5.); float cr = smoothstep(0.03,0.0,abs(vnoise(w*3.3)-0.5))*0.8;\n' +
    '     base = mix(vec3(0.55,0.78,0.95), vec3(0.85,0.95,1.0), fr) * 0.55 + bg*0.25 + cr*vec3(0.9,1.,1.);\n' +
    '     base = mix(base, vec3(0.75,0.9,1.0), smoothstep(0.08,0.,depth)*0.5);\n' +
    '     base += vec3(1.0,0.5,0.2)*heat*0.9; emis = max(emis, 0.25 + heat*0.6);\n' +
    '     rimCol = vec3(0.85,0.98,1.0); rimAmt = 1.3; gloss = 1.0;\n' +
    '   } else if(mat==6){ // salt: pink-white crystal, darkens and pits as water eats it\n' +
    '     vec2 tc = (floor(w)+0.5)/u_lvl; float wet = texture(u_heat, tc).r;\n' +
    '     vec2 cc = floor(w*3.); float fac = vnoise(cc*1.7); float sp = vnoise(w*18.);\n' +
    '     base = mix(vec3(0.82,0.7,0.76), vec3(1.0,0.93,0.95), fac*0.7+sp*0.3);\n' +
    '     base *= 0.9 + 0.2*step(0.5, fract(dot(w,vec2(2.1,1.3))));\n' +
    '     float pit = smoothstep(0.55, 0.75, vnoise(w*7.) + wet*0.6);\n' +
    '     base = mix(base, vec3(0.45,0.5,0.62), wet*0.5 + pit*wet*0.4);\n' +
    '     if(u_look==1) base *= 0.82;\n' +
    '     rimCol = vec3(1.0,0.88,0.94); rimAmt = 0.9; gloss = 0.8; emis = max(emis, 0.08);\n' +
    '   } else if(mat>=12){ // gate: energy barrier in the colour of the cup that opens it\n' +
    '     int gi = mat-12; vec3 gc = gi==0?u_cupCol[0].rgb:(gi==1?u_cupCol[1].rgb:(gi==2?u_cupCol[2].rgb:u_cupCol[3].rgb));\n' +
    '     float bars = 0.5+0.5*sin((w.x-w.y)*9.+u_time*5.);\n' +
    '     float flick = 0.75+0.25*sin(u_time*13.+w.x*3.);\n' +
    '     base = gc*(0.25+0.55*bars*flick) + vec3(0.04);\n' +
    '     rimCol = gc*1.4+0.2; rimAmt = 1.6; gloss = 0.6; emis = max(emis, 0.55*flick);\n' +
    '   } else if(mat>=8){ // sealed cup, filled with liquid\n' +
    '     int f = mat-8; vec3 lc = f==0?u_fc[0]:(f==1?u_fc[2]:u_fc[4]); vec3 dc = f==0?u_fc[1]:(f==1?u_fc[3]:u_fc[5]);\n' +
    '     float wv = fbm(w*2.+vec2(u_time*0.4,0.));\n' +
    '     base = mix(dc, lc, 0.35+0.5*wv) * 1.25; emis = 0.55;\n' +
    '     rimCol = lc*1.6+0.2; rimAmt = 1.5; gloss = 1.0;\n' +
    '   } else { // regular wall\n' +
    '     grainN = fbm(w*3.1);\n' +
    '     base = u_wall * (0.75 + 0.5*grainN);\n' +
    '     if(u_look==1) base = (u_wall*1.5 + vec3(0.13,0.15,0.2)) * (0.8 + 0.4*grainN);\n' +
    '     base += u_accent*0.05*smoothstep(0.2,1.2,depth);\n' +
    '     float facet = vnoise(floor(w*2.)+0.5);\n' +
    '     base *= 0.9+0.2*facet;\n' +
    '   }\n' +
    '   vec3 wc = base * (0.85 + 0.35*light*bevel);\n' +
    '   wc += vec3(1.)*pow(max(light,0.),6.)*bevel*0.35*gloss;\n' +
    '   if(u_look==1 && (mat==3 || mat==7 || mat==6)) rimCol = mix(rimCol, vec3(0.16,0.3,0.45), 0.7);\n' +
    '   float rim = smoothstep(0.07,0.0,depth);\n' +
    '   wc += rimCol * rim * rimAmt * (0.45 + 0.55*max(light,0.));\n' +
    '   wc += u_accent * smoothstep(0.35,0.05,depth) * 0.10 * rimAmt;\n' +
    '   emis = max(emis, rim*0.35*rimAmt);\n' +
    '   float aa = fwidth(d)*1.2 + 1e-4;\n' +
    '   float inside = smoothstep(aa, -aa, d);\n' +
    '   col = mix(col, wc, inside);\n' +
    '   if(mat!=3 && mat!=7 && mat<8) emis *= inside;\n' +
    ' } else if(u_look==2 && d < 0.2){ // geek: wireframe walls, outline + hatch\n' +
    '   float e = 0.03; vec2 g = vec2(sdfAt(w+vec2(e,0))-sdfAt(w-vec2(e,0)), sdfAt(w+vec2(0,e))-sdfAt(w-vec2(0,e)));\n' +
    '   vec2 n = length(g)>1e-5 ? normalize(g) : vec2(0.,-1.);\n' +
    '   int m = d>0. ? matAt(w - n*(d+0.06)) : mat;\n' +
    '   vec2 tc = (floor(w - n*max(d+0.06,0.))+0.5)/u_lvl; float heat = texture(u_heat, tc).r;\n' +
    '   vec3 lc = u_accent; float fillA = 0.08; float hatch = step(0.8, fract((w.x+w.y)*3.));\n' +
    '   if(m==2){ lc = mix(vec3(1.0,0.66,0.22), vec3(1.0,0.25,0.05), heat); fillA = 0.1 + heat*0.3; hatch = step(0.75, fract(w.y*5.)); }\n' +
    '   else if(m==3){ lc = vec3(0.55,0.95,1.0); fillA = 0.03; hatch = 0.; }\n' +
    '   else if(m==4){ lc = vec3(0.62,0.66,0.64); hatch = step(0.85, fract((w.x-w.y)*3.)) + step(0.85, fract((w.x+w.y)*3.)); }\n' +
    '   else if(m==7){ lc = mix(vec3(0.75,0.95,1.0), vec3(1.0,0.55,0.2), heat); hatch = step(0.8, fract(w.x*4.)) + step(0.8, fract(w.y*4.)); }\n' +
    '   else if(m==6){ lc = mix(vec3(1.0,0.85,0.92), vec3(0.6,0.7,0.9), heat); hatch = step(0.7, fract((w.x*2.+w.y)*2.)); }\n' +
    '   else if(m>=12){ int gi = m-12; lc = gi==0?u_cupCol[0].rgb:(gi==1?u_cupCol[1].rgb:(gi==2?u_cupCol[2].rgb:u_cupCol[3].rgb)); fillA = 0.16; hatch = step(0.6, fract((w.x-w.y)*3.+u_time*1.5)); }\n' +
    '   else if(m>=8){ int fq = m-8; lc = fq==0?u_fc[0]:(fq==1?u_fc[2]:u_fc[4]); fillA = 0.3; }\n' +
    '   float edge = 1.-smoothstep(dw*0.6, dw*1.9, abs(d));\n' +
    '   float inside = smoothstep(dw, -dw, d);\n' +
    '   col = mix(col, lc*(fillA + 0.16*clamp(hatch,0.,1.)), inside) + lc*edge;\n' +
    '   emis = max(emis, edge*0.55 + inside*(m>=12 ? 0.3 : (m>=8 && m<12 ? 0.25 : 0.)));\n' +
    ' }\n' +
    ' // ------- liquid -------\n' +
    ' vec2 fuv = v_uv;\n' +
    ' vec4 f = texture(u_fluid, fuv);\n' +
    ' float D = f.r+f.g+f.b;\n' +
    ' if(D > u_thresh*0.6){\n' +
    '   vec2 tx = u_fluidTexel*1.5;\n' +
    '   vec4 fl = texture(u_fluid, fuv-vec2(tx.x,0.)), fr = texture(u_fluid, fuv+vec2(tx.x,0.));\n' +
    '   vec4 fd = texture(u_fluid, fuv-vec2(0.,tx.y)), fu = texture(u_fluid, fuv+vec2(0.,tx.y));\n' +
    '   float Dl=fl.r+fl.g+fl.b, Dr=fr.r+fr.g+fr.b, Dd=fd.r+fd.g+fd.b, Du=fu.r+fu.g+fu.b;\n' +
    '   vec2 grad = vec2(Dr-Dl, Du-Dd); grad.y = -grad.y;\n' + // to y-down screen
    '   float edgeW = fwidth(D)*1.0 + 0.02;\n' +
    '   float alpha = smoothstep(u_thresh-edgeW, u_thresh+edgeW, D);\n' +
    '   vec3 cw = f.rgb/max(D,1e-4);\n' +
    '   float depthF = smoothstep(u_thresh, u_thresh+1.4, D);\n' +
    '   vec3 water = mix(u_fc[0], u_fc[1], depthF);\n' +
    '   vec3 oil = mix(u_fc[2], u_fc[3], depthF*0.8);\n' +
    '   vec2 lw = w*1.4 + vec2(0., u_time*0.25);\n' +
    '   float ln = cw.b > 0. ? fbm(lw*1.8 + fbm(lw*1.2 - u_time*0.1)*1.5) : 0.;\n' +
    '   vec3 lava = mix(u_fc[5], u_fc[4], smoothstep(0.25,0.75,ln)) + vec3(1.0,0.85,0.4)*pow(ln,4.)*1.4;\n' +
    '   vec3 fcol = water*cw.r + oil*cw.g + lava*cw.b;\n' +
    '   vec3 n = normalize(vec3(-grad*3.2, 1.));\n' +
    '   vec3 L = normalize(vec3(-0.45,-0.85,0.75));\n' +
    '   float spec = pow(max(dot(reflect(-L,n), vec3(0.,0.,1.)),0.), 48.);\n' +
    '   float fres = pow(1.-n.z, 2.);\n' +
    '   vec3 refr = background(px + n.xy*28.*u_scale*0.03);\n' +
    '   float opac = mix(0.72, 0.9, depthF)*cw.r + 0.9*cw.g + 1.0*cw.b;\n' +
    '   if(u_look==1) opac = max(opac, 0.9);\n' +
    '   vec3 liq = mix(refr*(0.6+0.4*cw.r), fcol, opac);\n' +
    '   float caust = cw.r > 0. && depthF < 1. ? smoothstep(0.55,0.9, fbm(w*3.+vec2(u_time*0.5,-u_time*0.3)))*(1.-depthF)*cw.r : 0.;\n' +
    '   liq += u_fc[0]*caust*0.35;\n' +
    '   float foam = clamp(f.a/max(D,1e-3)*1.6, 0., 1.);\n' +
    '   liq = mix(liq, vec3(0.92,0.98,1.0), foam*0.55*(cw.r+cw.g*0.5));\n' +
    '   liq += vec3(1.)*spec*(0.9 - 0.6*cw.b);\n' +
    '   liq += mix(vec3(0.6,0.9,1.0), vec3(1.,0.7,0.3), cw.g+cw.b)*fres*0.6;\n' +
    '   float surf = smoothstep(u_thresh+0.22, u_thresh+0.02, D);\n' +
    '   liq += mix(vec3(0.75,0.97,1.0), vec3(1.0,0.9,0.6), cw.g+cw.b)*surf*0.55;\n' +
    '   if(u_look==2){ // geek: flat phosphor fill, dither, bright surface line\n' +
    '     vec3 fc = u_fc[0]*cw.r + u_fc[2]*cw.g + mix(u_fc[4],u_fc[5],0.25)*cw.b;\n' +
    '     float dith = mod(floor(px.x/3.)+floor(px.y/3.), 2.);\n' +
    '     float inner = smoothstep(u_thresh+0.04, u_thresh+0.3, D);\n' +
    '     liq = fc*(0.28 + 0.2*dith*inner) + fc*(1.-inner)*1.15;\n' +
    '     col = mix(col, liq, alpha); emis = max(emis, alpha*((1.-inner)*0.6 + cw.b*0.35));\n' +
    '   } else {\n' +
    '   col = mix(col, liq, alpha);\n' +
    '   emis = max(emis, alpha*(cw.b*0.95 + spec*0.4 + fres*0.25 + surf*0.3*(1.-cw.b)));\n' +
    '   }\n' +
    ' }\n' +
    ' if(u_look==1) emis *= 0.35;\n' +
    ' o = vec4(col, emis);\n' +
    '}';

  // The sky behind the board: gradient and slowly drifting aurora, without the stars. It changes so
  // slowly across the screen that working it out once per 4x4 pixels and smoothing between them looks
  // the same as working it out for every pixel, at a sixteenth of the cost.
  var FS_SKY = '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
    'in vec2 v_uv; out vec4 o;\n' +
    'uniform vec2 u_res; uniform float u_time; uniform int u_look; uniform vec3 u_bgA, u_bgB, u_accent;\n' +
    NOISE + '\n' +
    'void main(){ vec2 px = vec2(v_uv.x*u_res.x, (1.-v_uv.y)*u_res.y);\n' +
    ' vec2 uv = px/u_res; float t = u_time*0.03;\n' +
    ' if(u_look==2){ o = vec4(vec3(0.0,0.03,0.012) + vec3(0.0,0.025,0.01)*(1.-uv.y), 1.); return; }\n' +
    ' vec3 c = u_look==1 ? mix(mix(vec3(0.975,0.982,1.0), u_accent, 0.07), mix(vec3(0.86,0.9,0.95), u_accent, 0.2), smoothstep(0.,1.,uv.y)) : mix(u_bgA, u_bgB, smoothstep(0.,1.,uv.y));\n' +
    ' vec2 q = vec2(uv.x*1.6, uv.y*2.2);\n' +
    ' float a = fbm(q + vec2(t, -t*0.7)); float b = fbm(q*1.7 - vec2(t*1.3, t*0.4) + a);\n' +
    ' float aur = smoothstep(0.35,0.95,b) * (0.6+0.4*sin(uv.x*6.+u_time*0.2));\n' +
    ' if(u_look==1) c = mix(c, u_accent*0.75, aur*0.1); else c += u_accent * aur * 0.22;\n' +
    ' o = vec4(c, 1.); }';

  // frosted glass behind the menu and game buttons: the finished scene, shrunk and blurred, shown
  // through the buttons by the final pass (the same look as the browser's backdrop blur, without the
  // browser blurring each button again every frame)
  var FS_DOWN = '#version 300 es\nprecision mediump float;\n' +
    'in vec2 v_uv; uniform sampler2D u_tex; uniform vec2 u_texel; out vec4 o;\n' +
    'void main(){ vec3 s = vec3(0.);\n' +
    ' for(int j=-1;j<=1;j+=2) for(int i=-1;i<=1;i+=2) s += texture(u_tex, v_uv+vec2(float(i),float(j))*u_texel).rgb;\n' +
    ' o = vec4(s/4., 1.); }';

  var VS_FX = '#version 300 es\n' +
    'layout(location=0) in vec2 a_corner; layout(location=1) in vec4 a_a; layout(location=2) in vec4 a_c;\n' +
    'uniform mat3 u_w2c; uniform vec2 u_px;\n' +
    'out vec2 v_c; out vec4 v_col; flat out int v_kind;\n' +
    'void main(){ // a_a: x,y,size,stretchAngle(packed) ; a_c: rgba premult, kind in a\n' +
    ' float kind = floor(a_c.a/2.); float al = fract(a_c.a/2.)*2.;\n' +
    ' vec3 c = u_w2c*vec3(a_a.xy,1.);\n' +
    ' float ang = a_a.w; float st = 1.0 + (kind==1. ? 2.2 : 0.);\n' +
    ' vec2 cr = a_corner*vec2(st,1.); vec2 r = vec2(cos(ang)*cr.x - sin(ang)*cr.y, sin(ang)*cr.x + cos(ang)*cr.y);\n' +
    ' gl_Position = vec4(c.xy + r*a_a.z*u_px, 0., 1.);\n' +
    ' v_c = a_corner; v_col = vec4(a_c.rgb, al); v_kind = int(kind); }';

  var FS_FX = '#version 300 es\nprecision mediump float;\n' +
    'in vec2 v_c; in vec4 v_col; flat in int v_kind; out vec4 o;\n' +
    'void main(){ float r = length(v_c); float a;\n' +
    ' if(v_kind==3){ a = smoothstep(1.,0.85,r)*smoothstep(0.6,0.8,r); }\n' + // ring
    ' else if(v_kind==4){ float s = max(1.-abs(v_c.x)*6., 0.)*max(1.-abs(v_c.y),0.) + max(1.-abs(v_c.y)*6., 0.)*max(1.-abs(v_c.x),0.); a = s + exp(-r*r*12.)*0.6; }\n' + // star sparkle
    ' else if(v_kind==2){ a = exp(-r*r*2.5)*0.5; }\n' + // smoke
    ' else { a = exp(-r*r*5.); }\n' +
    ' if(r>1.) discard; a *= v_col.a; o = vec4(v_col.rgb*a, a); }';

  var FS_BRIGHT = '#version 300 es\nprecision mediump float;\n' +
    'in vec2 v_uv; uniform sampler2D u_tex; uniform vec2 u_texel; out vec4 o;\n' +
    'void main(){ vec4 s = vec4(0.);\n' +
    ' for(int j=-1;j<=1;j+=2) for(int i=-1;i<=1;i+=2){ vec4 c = texture(u_tex, v_uv+vec2(float(i),float(j))*u_texel); s += vec4(c.rgb*c.a, 1.); }\n' +
    ' o = vec4(s.rgb/4., 1.); }';

  var FS_BLUR = '#version 300 es\nprecision mediump float;\n' +
    'in vec2 v_uv; uniform sampler2D u_tex; uniform vec2 u_dir; out vec4 o;\n' +
    'void main(){ vec3 c = texture(u_tex, v_uv).rgb*0.227;\n' +
    ' c += texture(u_tex, v_uv+u_dir*1.385).rgb*0.316; c += texture(u_tex, v_uv-u_dir*1.385).rgb*0.316;\n' +
    ' c += texture(u_tex, v_uv+u_dir*3.231).rgb*0.07; c += texture(u_tex, v_uv-u_dir*3.231).rgb*0.07;\n' +
    ' o = vec4(c,1.); }';

  var FS_FINAL = '#version 300 es\nprecision highp float;\nprecision highp int;\n' +
    'in vec2 v_uv; uniform sampler2D u_scene, u_bloom, u_frost; uniform vec2 u_res; uniform float u_time, u_bloomAmt, u_fade, u_fringe; uniform int u_look;\n' +
    'uniform vec4 u_wave[3];\n' + // x,y (uv), radius, strength
    'uniform vec4 u_gr[16]; uniform vec2 u_ga[16]; uniform int u_gn;\n' + // glass: rect (x0,y0,x1,y1 px, y down), (corner radius px, opacity)
    'out vec4 o;\n' +
    'float hash(vec2 p){ highp uvec2 v = uvec2(ivec2(floor(p)) + ivec2(1048576)); highp uint h = v.x*0x8da6b343u ^ v.y*0xd8163841u; h ^= h >> 16u; h *= 0x7feb352du; h ^= h >> 15u; h *= 0x846ca68bu; h ^= h >> 16u; return float(h >> 8u) * (1.0/16777216.0); }\n' +
    'void main(){ vec2 uv = v_uv; vec2 asp = vec2(u_res.x/u_res.y, 1.);\n' +
    ' for(int i=0;i<3;i++){ vec4 wv = u_wave[i]; if(wv.w<=0.) continue; vec2 dv = (uv-wv.xy)*asp; float r = length(dv);\n' +
    '   float band = exp(-pow((r-wv.z)*18.,2.)); uv -= normalize(dv+1e-5)/asp*band*wv.w*0.02; }\n' +
    ' vec2 cc = uv-0.5; float ca = dot(cc,cc)*0.006;\n' +
    ' vec3 col; if(u_fringe > 0.){ col.r = texture(u_scene, uv+cc*ca*4.).r; col.g = texture(u_scene, uv).g; col.b = texture(u_scene, uv-cc*ca*4.).b; } else col = texture(u_scene, uv).rgb;\n' +
    ' float g = 0.; vec2 gp = vec2(gl_FragCoord.x, u_res.y-gl_FragCoord.y);\n' +
    ' for(int i=0;i<16;i++){ if(i>=u_gn) break; vec4 r = u_gr[i]; vec2 hs = (r.zw-r.xy)*0.5; float rad = min(u_ga[i].x, min(hs.x,hs.y));\n' +
    '   vec2 q = abs(gp-(r.xy+r.zw)*0.5)-hs+rad; float d = length(max(q,0.))+min(max(q.x,q.y),0.)-rad; g = max(g, clamp(0.5-d,0.,1.)*u_ga[i].y); }\n' +
    ' if(g>0.) col = mix(col, texture(u_frost, uv).rgb, g);\n' +
    ' vec3 bl = texture(u_bloom, uv).rgb;\n' +
    ' col += bl*u_bloomAmt;\n' +
    ' float vig = smoothstep(1.15, 0.35, length(cc*vec2(1.0,0.85))*1.25);\n' +
    ' col *= mix(u_look==1 ? 0.86 : 0.55, 1.0, vig);\n' +
    ' if(u_look==1) col = min(col, vec3(1.)); else col = col/(1.+col*0.12);\n' + // soft tonemap
    ' if(u_look==2) col *= mix(0.84 + 0.16*step(1.0, mod(gl_FragCoord.y, 3.0)), 0.947, g);\n' + // scanlines (blurred to their average under glass)
    ' col = pow(col, vec3(0.95));\n' +
    ' col += (hash(gl_FragCoord.xy + fract(u_time)*100.)-0.5)*0.025*(1.-g);\n' +
    ' o = vec4(col*u_fade, 1.); }';

  function compile(gl, type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      var log = gl.getShaderInfoLog(s);
      var lines = src.split('\n').map(function (l, i) { return (i + 1) + ': ' + l; }).join('\n');
      throw new Error('Shader compile error: ' + log + '\n' + lines);
    }
    return s;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link error: ' + gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var info = gl.getActiveUniform(p, i); var name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
    return { p: p, u: u };
  }

  function Renderer(canvas, opts) {
    opts = opts || {};
    var gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: !!opts.preserve, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available on this device');
    this.gl = gl; this.canvas = canvas;
    this.halfFloat = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    var dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.info = (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) + (this.halfFloat ? ', float buffers' : ', 8-bit buffers');
    this.pSplat = program(gl, VS_SPLAT, FS_SPLAT);
    this.pComp = program(gl, VS_FULL, FS_COMP);
    this.pFx = program(gl, VS_FX, FS_FX);
    this.pBright = program(gl, VS_FULL, FS_BRIGHT);
    this.pBlur = program(gl, VS_FULL, FS_BLUR);
    this.pFinal = program(gl, VS_FULL, FS_FINAL);
    this.pSky = program(gl, VS_FULL, FS_SKY);
    this.pDown = program(gl, VS_FULL, FS_DOWN);
    this.glass = null; // {n, rects: Float32Array(64), extra: Float32Array(32), blur: px} set by the game each frame
    this.off = {}; // smoothness test only: {bloom, fringe, sky} switched off one at a time

    // geometry
    this.vaoFull = gl.createVertexArray(); gl.bindVertexArray(this.vaoFull);
    var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    this.vaoSplat = gl.createVertexArray(); gl.bindVertexArray(this.vaoSplat);
    var qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb); gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.splatBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.splatBuf);
    gl.bufferData(gl.ARRAY_BUFFER, 4 * 4 * 6000, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(1, 1);
    this.splatData = new Float32Array(4 * 6000);

    this.vaoFx = gl.createVertexArray(); gl.bindVertexArray(this.vaoFx);
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.fxBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, 32 * 2000, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    this.texSdf = this.makeTex(1, 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.texMat = this.makeTex(1, 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.NEAREST);
    this.texHeat = this.makeTex(1, 1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, gl.LINEAR);
    this.waves = [];
    this.quality = opts.quality || 1;
    this.sdfVersion = -1;
    this.theme = LG.THEMES ? LG.THEMES[0] : null;
    this.look = 0; // 0 dark, 1 light, 2 geek
    this.fade = 1;
  }

  Renderer.prototype.makeTex = function (w, h, ifmt, fmt, type, filter) {
    var gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };

  Renderer.prototype.makeTarget = function (w, h, hdr) {
    var gl = this.gl;
    var tex = hdr && this.halfFloat ? this.makeTex(w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR) : this.makeTex(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    var fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: tex, fb: fb, w: w, h: h };
  };

  Renderer.prototype.freeTarget = function (t) { if (!t) return; this.gl.deleteTexture(t.tex); this.gl.deleteFramebuffer(t.fb); };

  Renderer.prototype.resize = function (w, h) {
    if (this.w === w && this.h === h) return;
    this.w = w; this.h = h;
    this.canvas.width = w; this.canvas.height = h;
    ['tFluid', 'tScene', 'tB1', 'tB2', 'tSky', 'tF1', 'tF2'].forEach(function (k) { this.freeTarget(this[k]); this[k] = null; }, this);
    var fs = 0.5;
    this.tFluid = this.makeTarget(Math.max(2, Math.round(w * fs)), Math.max(2, Math.round(h * fs)), true);
    this.tScene = this.makeTarget(w, h, false);
    this.tB1 = this.makeTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), false);
    this.tB2 = this.makeTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), false);
    this.tSky = this.makeTarget(Math.max(2, Math.ceil(w / 4)), Math.max(2, Math.ceil(h / 4)), true);
    this.tF1 = this.makeTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), false);
    this.tF2 = this.makeTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), false);
  };

  Renderer.prototype.uploadLevel = function (sim) {
    var gl = this.gl;
    if (this.sdfVersion === sim.sdfVersion && this.simRef === sim) return;
    this.simRef = sim; this.sdfVersion = sim.sdfVersion;
    var n = sim.FW * sim.FH, a = new Uint8Array(n), m = new Uint8Array(n);
    for (var i = 0; i < n; i++) {
      var v = sim.sdf[i] * 0.5 + 0.5; a[i] = v < 0 ? 0 : (v > 1 ? 255 : Math.round(v * 255));
      m[i] = sim.mat[i];
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texSdf);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, sim.FW, sim.FH, 0, gl.RED, gl.UNSIGNED_BYTE, a);
    gl.bindTexture(gl.TEXTURE_2D, this.texMat);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, sim.FW, sim.FH, 0, gl.RED, gl.UNSIGNED_BYTE, m);
  };

  Renderer.prototype.uploadHeat = function (sim) {
    var gl = this.gl, n = sim.W * sim.H;
    var a = this._heat && this._heat.length === n ? this._heat : (this._heat = new Uint8Array(n));
    for (var i = 0; i < n; i++) {
      var h = sim.burning[i] > 0 ? 1 : Math.min(1, sim.heat[i] / 40) * 0.6;
      a[i] = Math.round(h * 255);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.texHeat);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, sim.W, sim.H, 0, gl.RED, gl.UNSIGNED_BYTE, a);
  };

  // view: {cx, cy (world center), angle, scale (px per tile), ox, oy (screen center px)}
  Renderer.prototype.matrices = function (view) {
    var c = Math.cos(view.angle), s = Math.sin(view.angle), k = view.scale;
    // world -> screen px: p' = O + k R (p - C)
    var a = k * c, b = -k * s, d = k * s, e = k * c;
    var tx = view.ox - (a * view.cx + b * view.cy), ty = view.oy - (d * view.cx + e * view.cy);
    // screen px -> clip: x' = 2x/w - 1, y' = 1 - 2y/h
    var W = this.w, H = this.h;
    var w2c = new Float32Array([
      2 * a / W, -2 * d / H, 0,
      2 * b / W, -2 * e / H, 0,
      2 * tx / W - 1, 1 - 2 * ty / H, 1]);
    // inverse: world = C + (1/k) R^T (p - O)
    var ik = 1 / k;
    var ia = ik * c, ib = ik * s, id = -ik * s, ie = ik * c;
    var itx = view.cx - (ia * view.ox + ib * view.oy), ity = view.cy - (id * view.ox + ie * view.oy);
    var s2w = new Float32Array([ia, id, 0, ib, ie, 0, itx, ity, 1]);
    return { w2c: w2c, s2w: s2w };
  };

  Renderer.prototype.worldToScreen = function (view, x, y) {
    var c = Math.cos(view.angle), s = Math.sin(view.angle), k = view.scale;
    var dx = x - view.cx, dy = y - view.cy;
    return [view.ox + k * (c * dx - s * dy), view.oy + k * (s * dx + c * dy)];
  };

  Renderer.prototype.addWave = function (u, v, strength) {
    this.waves.push({ x: u, y: v, r: 0, s: strength || 1 });
    if (this.waves.length > 3) this.waves.shift();
  };

  Renderer.prototype.render = function (sim, view, fx, time, dt) {
    var gl = this.gl, theme = this.theme || LG.THEMES[0];
    // graphics chip time, for the frame rate readout, where the phone allows measuring it
    var tq = this.timeGpu ? this.gpuQ() : null;
    if (tq) gl.beginQuery(tq.ext.TIME_ELAPSED_EXT, tq.q);
    // where the phone has no timer for the graphics chip: once in a while, wait for the chip to
    // finish everything before this frame, then time this frame from start to finished picture
    var px1 = null, tS = 0; this.stallMs = 0;
    if (!tq && this.timeGpu && this.syncProbe) { this.syncProbe = false; px1 = new Uint8Array(4); var t0 = performance.now(); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1); tS = performance.now(); this.stallMs = tS - t0; }
    this.uploadLevel(sim);
    this.uploadHeat(sim);
    var M = this.matrices(view);

    // ---- splat fluid ----
    var n = Math.min(sim.n, 6000), sd = this.splatData;
    for (var i = 0; i < n; i++) {
      var o = i * 4; sd[o] = sim.x[i]; sd[o + 1] = sim.y[i]; sd[o + 2] = sim.t[i];
      sd[o + 3] = Math.sqrt(sim.vx[i] * sim.vx[i] + sim.vy[i] * sim.vy[i]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tFluid.fb);
    gl.viewport(0, 0, this.tFluid.w, this.tFluid.h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    if (n > 0) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(this.pSplat.p);
      gl.uniformMatrix3fv(this.pSplat.u.u_w2c, false, M.w2c);
      gl.uniform1f(this.pSplat.u.u_size, 0.25);
      gl.uniform1f(this.pSplat.u.u_gain, this.halfFloat ? 0.26 : 0.2);
      gl.bindVertexArray(this.vaoSplat);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.splatBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sd, 0, n * 4);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.disable(gl.BLEND);
    }

    // ---- sky (a sixteenth of the pixels) ----
    var accent = this.look === 2 ? LG.GEEK_GREEN : theme.accent;
    var skyOn = !this.off.sky || this.skyAt !== this.tSky; this.skyAt = this.tSky;
    if (skyOn) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tSky.fb);
    gl.viewport(0, 0, this.tSky.w, this.tSky.h);
    var S = this.pSky; gl.useProgram(S.p);
    gl.uniform2f(S.u.u_res, this.w, this.h); gl.uniform1f(S.u.u_time, time); gl.uniform1i(S.u.u_look, this.look | 0);
    gl.uniform3fv(S.u.u_bgA, theme.bgA); gl.uniform3fv(S.u.u_bgB, theme.bgB); gl.uniform3fv(S.u.u_accent, accent);
    gl.bindVertexArray(this.vaoFull);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // ---- composite ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tScene.fb);
    gl.viewport(0, 0, this.w, this.h);
    var P = this.pComp, U = P.u;
    gl.useProgram(P.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tFluid.tex); gl.uniform1i(U.u_fluid, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.texSdf); gl.uniform1i(U.u_sdf, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.texMat); gl.uniform1i(U.u_mat, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, this.texHeat); gl.uniform1i(U.u_heat, 3);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, this.tSky.tex); gl.uniform1i(U.u_sky, 4);
    gl.uniformMatrix3fv(U.u_s2w, false, M.s2w);
    gl.uniform2f(U.u_res, this.w, this.h);
    gl.uniform2f(U.u_lvl, sim.W, sim.H);
    gl.uniform2f(U.u_fluidTexel, 1 / this.tFluid.w, 1 / this.tFluid.h);
    gl.uniform1f(U.u_time, time); gl.uniform1f(U.u_angle, view.angle);
    gl.uniform1f(U.u_scale, view.scale); gl.uniform1f(U.u_thresh, 0.32);
    gl.uniform3fv(U.u_bgA, theme.bgA); gl.uniform3fv(U.u_bgB, theme.bgB); gl.uniform3fv(U.u_accent, accent);
    gl.uniform1i(U.u_look, this.look | 0);
    gl.uniform3fv(U.u_wall, theme.wall); gl.uniform3fv(U.u_wallRim, theme.rim);
    gl.uniform3fv(U.u_fc, LG.FLUID_COLORS_FLAT);
    var rects = new Float32Array(16), cols = new Float32Array(16), st = new Float32Array(16);
    var nc = Math.min(4, sim.cups.length);
    for (i = 0; i < nc; i++) {
      var cup = sim.cups[i];
      rects.set(cup.rect, i * 4);
      var fc = LG.cupColor(cup.fluid);
      cols.set([fc[0], fc[1], fc[2], cup.progress], i * 4);
      st.set([cup.sealed ? 1 : 0, cup.sealT, 0, 0], i * 4);
    }
    gl.uniform4fv(U.u_cupRect, rects); gl.uniform4fv(U.u_cupCol, cols); gl.uniform4fv(U.u_cupState, st);
    gl.uniform1i(U.u_cups, nc);
    gl.bindVertexArray(this.vaoFull);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- fx particles ----
    if (fx && fx.count > 0) {
      gl.enable(gl.BLEND);
      // light look: normal premultiplied blending so splashes stay visible on a pale background
      if (this.look === 1) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE); else gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
      gl.useProgram(this.pFx.p);
      gl.uniformMatrix3fv(this.pFx.u.u_w2c, false, M.w2c);
      gl.uniform2f(this.pFx.u.u_px, 2 * view.scale / this.w, 2 * view.scale / this.h);
      gl.bindVertexArray(this.vaoFx);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
      var cnt = fx.fill(view.angle);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fx.buf, 0, cnt * 8);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cnt);
      gl.disable(gl.BLEND);
    }

    // ---- bloom ----
    gl.bindVertexArray(this.vaoFull);
    if (!this.off.bloom) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tB1.fb); gl.viewport(0, 0, this.tB1.w, this.tB1.h);
    gl.useProgram(this.pBright.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tScene.tex);
    gl.uniform1i(this.pBright.u.u_tex, 0); gl.uniform2f(this.pBright.u.u_texel, 1 / this.w, 1 / this.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(this.pBlur.p); gl.uniform1i(this.pBlur.u.u_tex, 0);
    for (var pass = 0; pass < 2; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.tB2.fb);
      gl.bindTexture(gl.TEXTURE_2D, this.tB1.tex);
      gl.uniform2f(this.pBlur.u.u_dir, (1 + pass) / this.tB1.w, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.tB1.fb);
      gl.bindTexture(gl.TEXTURE_2D, this.tB2.tex);
      gl.uniform2f(this.pBlur.u.u_dir, 0, (1 + pass) / this.tB1.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    }

    // ---- frosted glass under the buttons: the scene shrunk to a quarter and blurred ----
    var G = this.glass, gn = G && G.n > 0 ? Math.min(16, G.n) : 0;
    if (gn) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.tF1.fb); gl.viewport(0, 0, this.tF1.w, this.tF1.h);
      gl.useProgram(this.pDown.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tScene.tex);
      gl.uniform1i(this.pDown.u.u_tex, 0); gl.uniform2f(this.pDown.u.u_texel, 1 / this.w, 1 / this.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      // three blur passes; their spread is set so the total matches the buttons' blur radius
      var a = Math.max(0.3, (G.blur || 0) / 4 / 4.4);
      gl.useProgram(this.pBlur.p); gl.uniform1i(this.pBlur.u.u_tex, 0);
      for (var gp = 0; gp < 3; gp++) {
        var sp = a * (1 + gp * 0.5);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.tF2.fb); gl.bindTexture(gl.TEXTURE_2D, this.tF1.tex);
        gl.uniform2f(this.pBlur.u.u_dir, sp / this.tF1.w, 0); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.tF1.fb); gl.bindTexture(gl.TEXTURE_2D, this.tF2.tex);
        gl.uniform2f(this.pBlur.u.u_dir, 0, sp / this.tF1.h); gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }

    // ---- final ----
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.w, this.h);
    var F = this.pFinal;
    gl.useProgram(F.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tScene.tex); gl.uniform1i(F.u.u_scene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.tB1.tex); gl.uniform1i(F.u.u_bloom, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tF1.tex); gl.uniform1i(F.u.u_frost, 2);
    gl.uniform1i(F.u.u_gn, gn);
    if (gn) { gl.uniform4fv(F.u.u_gr, G.rects); gl.uniform2fv(F.u.u_ga, G.extra); }
    gl.uniform2f(F.u.u_res, this.w, this.h); gl.uniform1f(F.u.u_time, time);
    gl.uniform1f(F.u.u_bloomAmt, this.off.bloom ? 0 : [1.25, 0.35, 1.0][this.look | 0]); gl.uniform1f(F.u.u_fringe, this.off.fringe ? 0 : 1); gl.uniform1i(F.u.u_look, this.look | 0); gl.uniform1f(F.u.u_fade, this.fade);
    var wv = new Float32Array(12);
    for (i = this.waves.length - 1; i >= 0; i--) {
      var w = this.waves[i]; w.r += dt * 0.9; w.s *= Math.pow(0.12, dt);
      if (w.r > 1.6 || w.s < 0.02) { this.waves.splice(i, 1); continue; }
    }
    for (i = 0; i < this.waves.length; i++) { var q = this.waves[i]; wv.set([q.x, q.y, q.r, q.s], i * 4); }
    gl.uniform4fv(F.u.u_wave, wv);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (tq) { gl.endQuery(tq.ext.TIME_ELAPSED_EXT); tq.busy = true; }
    if (px1) { var t2 = performance.now(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1); var ms2 = performance.now() - tS; this.gpuLast = ms2; this.gpuLastAt = performance.now(); this.stallMs += performance.now() - t2; this.gpuMs = this.gpuMs == null ? ms2 : this.gpuMs * 0.6 + ms2 * 0.4; this.gpuSync = true; }
  };

  // one timer query in flight at a time; returns it when it is free to start again
  Renderer.prototype.gpuQ = function () {
    var gl = this.gl;
    if (this.gpuT === undefined) {
      var ext = null; try { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch (e) { }
      this.gpuT = ext ? { ext: ext, q: gl.createQuery(), busy: false } : null;
      this.gpuMs = null;
    }
    var T = this.gpuT; if (!T) return null;
    if (T.busy) {
      if (!gl.getQueryParameter(T.q, gl.QUERY_RESULT_AVAILABLE)) return null;
      var dis = gl.getParameter(T.ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(T.q, gl.QUERY_RESULT);
      T.busy = false;
      if (!dis) { var ms = ns / 1e6; this.gpuMs = this.gpuMs == null ? ms : this.gpuMs * 0.8 + ms * 0.2; }
      if ((this.gpuSkip = (this.gpuSkip || 0) + 1) % 4) return null; // measure every few frames
    }
    return T;
  };

  // Reads back a few pixels to check the pipeline really draws. Call right after render().
  Renderer.prototype.diagnose = function () {
    var gl = this.gl, px = new Uint8Array(4), out = { err: gl.getError(), lost: gl.isContextLost(), half: this.halfFloat };
    var self = this;
    function status(t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); var s = gl.checkFramebufferStatus(gl.FRAMEBUFFER); return s === gl.FRAMEBUFFER_COMPLETE ? 'ok' : s; }
    out.fluid = status(this.tFluid); out.sceneFb = status(this.tScene);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.tScene.fb);
    var sum = 0, pts = [[0.5, 0.5], [0.2, 0.15], [0.8, 0.85]];
    pts.forEach(function (p) { gl.readPixels(Math.floor(self.w * p[0]), Math.floor(self.h * p[1]), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); sum += px[0] + px[1] + px[2]; });
    out.scene = sum;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    sum = 0;
    pts.forEach(function (p) { gl.readPixels(Math.floor(self.w * p[0]), Math.floor(self.h * p[1]), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); sum += px[0] + px[1] + px[2]; });
    out.screen = sum; out.err2 = gl.getError(); out.size = this.w + 'x' + this.h;
    return out;
  };

  // Rebuild the render targets with plain 8-bit textures (fallback for odd GPUs).
  Renderer.prototype.safeMode = function () {
    this.halfFloat = false; var w = this.w, h = this.h; this.w = 0; this.resize(w, h);
  };

  LG.Renderer = Renderer;
})(window);
