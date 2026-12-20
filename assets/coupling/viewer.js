/* XCT Mining | 140B. The coordinates come from the saved assembly display mesh.
 * Only the viewing angles, colours and explosion offsets are presentation choices.
 */
(() => {
  "use strict";
  // On disk, clean site paths need their HTML filenames. Preserve local anchors.
  if (location.protocol === "file:") {
    for (const link of document.querySelectorAll("a[href]")) {
      const [name, hash = ""] = link.getAttribute("href").split("#");
      if (name !== "/" && !/^[a-z0-9-]+$/.test(name)) continue;
      const file = name === "/" ? "index" : name;
      link.setAttribute("href", file + ".html" + (hash ? "#" + hash : ""));
    }
  }

  const PI = Math.PI, TAU = PI * 2;
  const {sin, cos, hypot} = Math;
  const polar = (r, y, a) => [r*sin(a), y, r*cos(a)];
  // Occurrence order: cover, shear ring, inner sleeve, flanged outer sleeve,
  // opposing handles, rear bearing and front bearing. Never split the flange.
  const travel = [
    [0,-2.16,0], [0,.54,0], [0,2.38,0], [0,-.72,0],
    [-.44,.54,.096], [.44,.54,-.096], [0,.09,0], [0,-1.54,0]
  ];

  async function readAssembly() {
    const data = window.XCT_140B;
    if (!data || !window.DecompressionStream) return null;
    const compressed = Uint8Array.from(atob(data.mesh), c => c.charCodeAt(0));
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
    const buffer = await new Response(stream).arrayBuffer();
    let offset = 0;
    const parts = data.parts.map(([count, size]) => {
      const vertices = new Int16Array(buffer, offset, count * 6);
      offset += vertices.byteLength;
      const indices = new Uint16Array(buffer, offset, size);
      offset += indices.byteLength;
      return {vertices, indices};
    });
    if (offset !== buffer.byteLength || data.instances.length !== travel.length) {
      throw new Error("Invalid 140B display mesh");
    }
    return data.instances.map(({part, axes, origin}, index) => {
      const {vertices, indices} = parts[part];
      const points = new Float32Array(vertices.length);
      // Transform each occurrence once. Positions and normals share the same basis.
      for (let i=0; i<vertices.length; i+=3) {
        const normal = i % 6 !== 0;
        for (let k=0; k<3; k++) {
          const value = vertices[i]*axes[k] + vertices[i+1]*axes[k+3] + vertices[i+2]*axes[k+6];
          points[i+k] = normal ? value/32766 : origin[k]+value/20480;
        }
      }
      return {part, points, indices, shift:travel[index]};
    });
  }

  // Intersect the actual triangles with one radial half-plane. Filling alternating
  // intervals separately for each solid preserves holes, clearances and races.
  function sectionFace({points, indices}, angle, out) {
    const s=sin(angle), c=cos(angle);
    const distance = new Float32Array(points.length/6);
    for (let i=0; i<distance.length; i++) distance[i]=points[6*i]*c-points[6*i+2]*s;
    function intersect(i,j) {
      if (i>j) [i,j]=[j,i]; // identical endpoints on shared edges
      const f=distance[i]/(distance[i]-distance[j]);
      const a=i*6, b=j*6;
      const coord=k=>points[a+k]+f*(points[b+k]-points[a+k]);
      return [coord(0)*s+coord(2)*c,coord(1)];
    }
    const edges=[], levels=new Set();
    for (let i=0; i<indices.length; i+=3) {
      const a=indices[i], b=indices[i+1], d=indices[i+2];
      const A=distance[a]<0, B=distance[b]<0, D=distance[d]<0;
      if (A===B && B===D) continue;
      let lo=A!==B ? intersect(a,b) : intersect(a,d);
      let hi=B!==D ? intersect(b,d) : intersect(a,d);
      if (lo[0]+hi[0]<0 || lo[1]===hi[1]) continue;
      if (lo[1]>hi[1]) [lo,hi]=[hi,lo];
      edges.push({lo,hi});
      levels.add(lo[1]);
      levels.add(hi[1]);
    }
    edges.sort((a,b)=>a.lo[1]-b.lo[1]);
    const ys=[...levels].sort((a,b)=>a-b);
    const sign=angle>0 ? 1 : -1;
    function vertex(r,y) { out.push(r*s,y,r*c,-sign*c,0,sign*s); }
    let active=[], next=0;
    const at=({lo,hi},y)=>lo[0]+(hi[0]-lo[0])*((y-lo[1])/(hi[1]-lo[1]));
    for (let i=1; i<ys.length; i++) {
      const bottom=ys[i-1], top=ys[i], mid=(bottom+top)*.5;
      active=active.filter(e=>e.hi[1]>bottom);
      while (next<edges.length && edges[next].lo[1]<=bottom) active.push(edges[next++]);
      active.sort((a,b)=>at(a,mid)-at(b,mid));
      for (let j=1; j<active.length; j+=2) {
        const left=active[j-1], right=active[j];
        const a=at(left,bottom), b=at(right,bottom), d=at(left,top), e=at(right,top);
        vertex(a,bottom); vertex(b,bottom); vertex(d,top);
        vertex(d,top); vertex(b,bottom); vertex(e,top);
      }
    }
  }

  const vertexSource = `
    attribute vec3 position, normal;
    uniform vec2 yaw, pitch, roll, scale;
    uniform vec3 offset;
    varying vec3 vPoint, vNormal, vView;
    vec2 rotate(vec2 v,vec2 angle) {
      return vec2(dot(v,angle),v.y*angle.x-v.x*angle.y);
    }
    vec3 camera(vec3 p) {
      p.xz=rotate(p.xz,yaw);
      p.zy=rotate(p.zy,pitch);
      p.xy=rotate(p.xy,roll);
      return p;
    }
    void main(){
      vPoint=position;
      vView=camera(position+offset);
      vNormal=camera(normal);
      gl_Position=vec4(vView.xy*scale,-vView.z*.2,1.);
    }
  `;
  const fragmentSource = `
    precision highp float;
    varying vec3 vPoint, vNormal, vView;
    uniform float cut, spread, part;
    uniform vec2 pitch, roll;
    uniform bool section;
    float grain(vec2 p) {
      vec3 h=fract(p.xyx*vec3(.1031,.103,.0973));
      h+=dot(h,h.yzx+33.33);
      return fract((h.x+h.y)*h.z);
    }
    float lobe(float d,float width) {
      return exp(-d*d/(width*width));
    }
    // Virtual studio strips across a dark cyclorama.
    vec3 studio(vec3 r) {
      float a=atan(r.x,r.z);
      float b=r.y;
      vec3 cool=vec3(.8,.9,1.), warm=vec3(1.,.73,.45);
      vec3 c=vec3(.13,.15,.18)+cool*.13*(1.+b);
      c+=cool*(.67*lobe(a+1.13,.72)+.78*lobe(a+1.25,.16));
      c+=vec3(1.,.99,.98)*(.44*lobe(a-.48,.52)+.6*lobe(a-.39,.09));
      c+=cool*(.85*lobe(a-2.38,.24)+.36*lobe(a-2.12,.3));
      c+=cool*1.2*lobe(a+2.76,.26);
      c+=warm*.69*lobe(a-1.74,.15);
      c*=1.-.61*lobe(b+.28,.18);
      c+=vec3(1.,.98,.96)*(.85*lobe(b-.74,.27)+.7*lobe(b-.82,.045));
      c+=cool*.44*lobe(b+.85,.14);
      return c;
    }
    void main(){
      vec3 p=vPoint;
      float r=length(p.xz), y=p.y;
      if(!section && cut>0. && p.z>r*cos(cut)) discard;
      vec3 n=normalize(vNormal);
      if(n.z<0.) n=-n;
      float dust=grain(gl_FragCoord.xy)-.5;
      if(section) {
        // Different finishes distinguish the components at their mating surfaces.
        vec3 tint=vec3(.94,.82,.65);
        if(part==1. || part==4.) tint=vec3(1.,.77,.29);
        if(part==2.) tint=vec3(.48,.76,.94);
        if(part==3.) tint=vec3(1.,.425,.13);
        if(part==5.) tint=vec3(.79,.84,.91);
        float slope=part==2. || part==5. ? -1. : 1.;
        float hatch=.82-.68*pow(.5+.5*cos((y+r*slope)*182.),4.);
        gl_FragColor=vec4(tint*(.70+.17*abs(n.z)+.13*hatch)+dust*.04,1.);
        return;
      }
      vec3 V=normalize(vec3(-vView.xy*.15,1.));
      float angle=atan(p.x,p.z);
      float axial=abs(dot(n,vec3(roll.y,roll.x,pitch.y/pitch.x))*pitch.x);
      float lathe=axial>.97 ? r : y;
      float line=grain(vec2(floor(lathe*680.),.4))-.5;
      float brush=grain(vec2(floor(lathe*400.),floor(angle*8.)))-.5;
      vec3 metal=studio(reflect(-V,n));
      if(axial>.97 && part!=4.) {
        float spoke=sin(angle+.48);
        float glint=pow(abs(spoke),20.)+.65*pow(abs(cos(angle+.35)),12.);
        metal=metal*.26+vec3(.91,.925,.95)*(.37+.46*glint+.13*sin(4.*angle+1.));
      }
      float diffuse=.65+.33*dot(n,normalize(vec3(-.5,.82,.4)));
      vec3 color=.63*metal+.16*diffuse;
      float ao=1.;
      if(part==0.) color*=vec3(.93,.93,.91);
      if(part==1.) color*=vec3(.73,.78,.84);
      if(part==2.) {
        if(r<.46) ao*=.32+.47*pow(abs(y)*1.3,3.);
        color*=vec3(.89,.97,1.);
      }
      if(part==3.) {
        if(r<.70) ao*=.48+.30*spread;
        if(r>.84 && y<-.46) ao*=1.-.64*lobe(r-.855,.115);
        if(r>1.015 && r<1.14 && axial<.98 && y<-.47) ao*=.46;
        ao*=1.-(.50-.44*spread)*lobe(y-.46,.07);
      }
      if(part==4.) color=(color+.12)*vec3(1.10,.78,.39);
      if(part==5.) color*=vec3(.89,.94,1.04);
      color+=pow(1.-clamp(dot(n,V),0.,1.),4.)*vec3(.26,.32,.38);
      color=pow(max(ao*color,vec3(.003)),vec3(1.10));
      color-=max(color-.84,0.)*.65;
      color+=(line*.07+brush*.04+dust*.06)*(.48+.6*min(1.,color.r));
      gl_FragColor=vec4(color,1.);
    }
  `;

  function createRenderer(canvas, assembly) {
    const gl=canvas.getContext("webgl",{antialias:true,alpha:true});
    if (!gl) return null;
    const program=gl.createProgram();
    for (const [type,src] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,src);
      gl.compileShader(shader);
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const position=gl.getAttribLocation(program,"position");
    const normal=gl.getAttribLocation(program,"normal");
    gl.enableVertexAttribArray(position);
    gl.enableVertexAttribArray(normal);
    const uniform={};
    for(const name of ["yaw","pitch","roll","scale","spread","cut","part","section","offset"]) {
      uniform[name]=gl.getUniformLocation(program,name);
    }
    const buffers=assembly.map(item=>{
      const surface=gl.createBuffer(), elements=gl.createBuffer(), caps=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,surface);
      gl.bufferData(gl.ARRAY_BUFFER,item.points,gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,item.indices,gl.STATIC_DRAW);
      return {surface,elements,caps,capCount:0,angle:null};
    });
    function bind(buffer) {
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.vertexAttribPointer(position,3,gl.FLOAT,false,24,0);
      gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);
    }
    gl.enable(gl.DEPTH_TEST);
    return (view,unit)=>{
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      for(const k of ["yaw","pitch","roll"]) gl.uniform2f(uniform[k],cos(view[k]),sin(view[k]));
      gl.uniform1f(uniform.cut,view.cut);
      gl.uniform1f(uniform.spread,view.spread);
      gl.uniform2f(uniform.scale,unit*2/canvas.width,unit*2/canvas.height);
      assembly.forEach((item,i)=>{
        const gpu=buffers[i];
        const [x,y,z]=item.shift;
        gl.uniform3f(uniform.offset,x*view.spread,y*view.spread,z*view.spread);
        gl.uniform1f(uniform.part,item.part);
        gl.uniform1i(uniform.section,0);
        bind(gpu.surface);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gpu.elements);
        gl.drawElements(gl.TRIANGLES,item.indices.length,gl.UNSIGNED_SHORT,0);
        if(view.cut<=0) return;
        bind(gpu.caps);
        if(gpu.angle!==view.cut) {
          const faces=[];
          sectionFace(item,view.cut,faces);
          sectionFace(item,-view.cut,faces);
          gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(faces),gl.DYNAMIC_DRAW);
          gpu.capCount=faces.length/6;
          gpu.angle=view.cut;
        }
        gl.uniform1i(uniform.section,1);
        gl.drawArrays(gl.TRIANGLES,0,gpu.capCount);
      });
    };
  }
  const views=[
    {yaw:-.12,pitch:.63,roll:.52,cut:0,spread:0,zoom:1},
    {yaw:-.08,pitch:.40,roll:.41,cut:PI/3,spread:0,zoom:1},
    {yaw:-.12,pitch:.215,roll:.87,cut:0,spread:1,zoom:.47}
  ];
  const stage=document.querySelector(".stage");
  const canvas=stage.querySelector("canvas");
  const still=stage.querySelector(".poster");
  const buttons=[...document.querySelectorAll("[data-view]")];
  const pins=[...stage.querySelectorAll(".pin")];
  const pinNames=[
    ["bore","port","flange"],
    ["inner","bearing","outer"],
    ["inner","ring","outer","grip","bearing","cover"]
  ];
  for(const name of pinNames[2].slice(3)) {
    const pin=pins[0].cloneNode(true);
    pin.dataset.part=name;
    stage.insertBefore(pin,stage.querySelector(".pin-info"));
    pins.push(pin);
  }
  const note=document.querySelector(".view-note");
  const play=document.querySelector(".play");
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  const $=selector=>document.querySelector(selector);
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const initialView=new URLSearchParams(location.search).get("view");
  let mode=initialView==="cutaway" ? 1 : initialView==="exploded" ? 2 : 0;
  let renderer=null, view={...views[0]}, transition=null, raf=0, dragging=null;
  let visible=true, elapsed=0, playing=false, previous=0, zoom=1;
  const adjust=$(".adjust"), slider=adjust.querySelector("input");
  const rangeName=adjust.querySelector("span"), rangeValue=adjust.querySelector("output");
  const gesture=$(".gesture");
  function syncControl() {
    adjust.hidden=!renderer || !mode || playing;
    gesture.hidden=!renderer || !adjust.hidden;
    if(adjust.hidden) return;
    const angle=mode===1;
    rangeName.textContent=angle ? rangeName.dataset.angle : rangeName.dataset.spacing;
    slider.min=angle ? 40 : 0;
    slider.max=angle ? 144 : 100;
    const pose=transition ? views[mode] : view;
    slider.value=angle ? Math.round(pose.cut*360/PI) : Math.round(pose.spread*100/views[2].spread);
    rangeValue.value=slider.value+(angle?"°":"%");
    slider.setAttribute("aria-valuetext",rangeValue.value);
  }
  slider.addEventListener("input",()=>{
    closePin();
    if(transition) { view={...views[mode]}; transition=null; }
    if(mode===1) view.cut=Number(slider.value)*PI/360;
    if(mode===2) {
      const fraction=slider.value/100;
      view.spread=views[2].spread*fraction;
      view.zoom=1/(1+fraction*(1/views[2].zoom-1));
    }
    syncControl();
    schedule();
  });
  const popup=$(".pin-info");
  let selected=-1;
  function closePin() {
    popup.hidden=true;
    selected=-1;
    pins.forEach(pin=>pin.setAttribute("aria-expanded","false"));
  }
  function placePins(unit,w,h,pose) {
    const {yaw:a,pitch:b,roll:c,spread}=pose;
    // The labels refer to the default orientation of each view. Hide them
    // when the reverse side is in front, or while a part is moving.
    const away=mode===2 && spread<.80 || Math.cos(a-views[mode].yaw)<.8 || b<.21 || b>.98 || transition || playing || dragging;
    if(away) { pins.forEach(pin=>pin.hidden=true); return; }
    // Hotspots are on the assembled part, on a live cut plane, or on the
    // corresponding separated occurrence. The values match the poster poses too.
    const onPart=(i,x,y,z)=>[x,y,z].map((n,j)=>n+spread*travel[i][j]);
    const positions=[
      [polar(.444,.7656,1.12), polar(.813,-.10625,.0571), polar(1.01,-.478,-1.11)],
      [polar(.50,.15,-pose.cut), polar(.635,-.554,pose.cut), polar(.98,-.56,-pose.cut)],
      [onPart(2,-.27,.14,.49), onPart(1,0,.54,.81), onPart(3,-.55,-.21,.61),
       onPart(4,-.93,.65,.20), onPart(7,.56,-.53,.35), onPart(0,-.52,-.69,.18)]
    ][mode];
    // Keep small pieces and the port visible at phone sizes.
    const leaders=[{0:[-25,-27],1:[17,-31]}, {1:[-16,31]}, {3:[-31,-12],4:[24,22],5:[-20,25]}][mode];
    pins.forEach((pin,i)=>{
      if(!positions[i]) { pin.hidden=true; return; }
      const [x,y,z]=positions[i];
      const u=x*cos(a)+z*sin(a), v=y*cos(b)-(z*cos(a)-x*sin(a))*sin(b);
      const px=w/2+unit*(u*cos(c)+v*sin(c)), py=h/2-unit*(v*cos(c)-u*sin(c));
      const [dx,dy]=leaders[i] || [0,0];
      const left=clamp(px+dx,22,w-22), top=clamp(py+dy,22,h-22);
      pin.hidden=px<0 || px>w || py<0 || py>h;
      pin.style.setProperty("--lead",hypot(px-left,py-top)+"px");
      pin.style.setProperty("--direction",Math.atan2(py-top,px-left)+"rad");
      pin.style.left=left+"px";
      pin.style.top=top+"px";
      if(selected===i && !popup.hidden) {
        popup.style.left=clamp(left-popup.offsetWidth/2,8,w-popup.offsetWidth-8)+"px";
        const y=top>popup.offsetHeight+40 ? top-popup.offsetHeight-28 : top+28;
        popup.style.top=clamp(y,4,h-popup.offsetHeight-4)+"px";
      }
    });
  }
  function draw() {
    const w=stage.clientWidth,h=stage.clientHeight;
    const size=Math.min(w,h);
    if (!size) return;
    // Use the height of a portrait screen for the exploded assembly.
    const upright=renderer ? clamp((h/w-1.05)*2,0,1)*view.spread/views[2].spread : 0;
    const pose=upright ? {...view,roll:view.roll-.7*upright} : view;
    const fit=size*.352*view.zoom*(1+.43*upright);
    const reach=Math.max(Math.abs(sin(pose.roll))/(renderer?w:size),Math.abs(cos(pose.roll))/(renderer?h:size));
    const limit=.485/(reach*Math.abs(cos(pose.pitch))*(.77+2.38*view.spread)+.82/size);
    const unit=Math.min(fit,limit)*zoom;
    if(renderer) {
      const dpr=Math.min(devicePixelRatio||1,2,1600/Math.max(w,h));
      const width=Math.round(w*dpr), height=Math.round(h*dpr);
      if(canvas.width!==width || canvas.height!==height) {
        canvas.width=width;
        canvas.height=height;
      }
      renderer(pose,unit*dpr);
    } else {
      const pixels=size*zoom;
      still.style.width=still.style.height=pixels+"px";
      still.style.clipPath="inset("+Math.max(0,(pixels-h)/2)+"px "+Math.max(0,(pixels-w)/2)+"px)";
    }
    $(".zoom-in").disabled=zoom>=1.59;
    $(".zoom-out").disabled=zoom<=.76;
    placePins(unit,w,h,pose);
  }
  function schedule() {
    if(!raf && visible && !document.hidden) raf=requestAnimationFrame(frame);
  }
  function frame(now) {
    raf=0;
    const dt=previous ? Math.min(now-previous,100) : 0;
    previous=now;
    if(transition) {
      const t=clamp((now-transition.start)/transition.duration,0,1);
      const f=t*t*(3-2*t);
      for(const key of Object.keys(view)) {
        const start=transition.from[key], end=views[mode][key];
        // Interpolate the camera distance, so the parts stay in frame during separation.
        view[key]=key==="zoom" ? 1/((1-f)/start+f/end) : start*(1-f)+end*f;
      }
      // Reassemble before cutting, or close the section before separating parts.
      if(transition.from.cut>0 && mode===2) {
        view.cut=transition.from.cut*Math.max(0,1-3*f);
        view.spread=Math.max(0,(3*f-1)/2);
      } else if(transition.from.spread>0 && mode===1) {
        view.spread=transition.from.spread*Math.max(0,1-1.5*f);
        view.cut=views[1].cut*Math.max(0,3*f-2);
      }
      if(t===1) transition=null;
    }
    if(playing) {
      elapsed+=dt;
      if(!transition && !motion.matches && renderer) {
        const t=clamp((elapsed-900)/4400,0,1)*TAU;
        view.yaw=views[mode].yaw+(mode===1 ? .32 : .82)*sin(t);
        view.pitch=views[mode].pitch+.07*(1-cos(t));
      }
      if(elapsed>=5500) {
        elapsed=0;
        if(mode===2) stopDemo();
        else choose(mode+1);
      }
    }
    draw();
    if(transition || playing) schedule();
    else previous=0;
  }
  function choose(index, intro=false) {
    closePin();
    mode=index;
    zoom=1;
    const button=buttons[index];
    buttons.forEach((item,i)=>item.setAttribute("aria-pressed",i===mode));
    note.textContent=button.dataset.description;
    const label=button.querySelector("strong").textContent;
    still.src=button.querySelector("img").getAttribute("src");
    still.alt=label;
    canvas.setAttribute("aria-label",label+" · "+gesture.textContent.trim());
    pins.forEach((pin,i)=>{
      pin.hidden=true;
      if (!pinNames[index][i]) return;
      pin.dataset.part=pinNames[index][i];
      pin.setAttribute("aria-label",$("#"+pin.dataset.part).content.querySelector("strong").textContent);
    });
    if(renderer && !motion.matches) {
      view.yaw=views[mode].yaw+Math.atan2(sin(view.yaw-views[mode].yaw),cos(view.yaw-views[mode].yaw));
      transition={start:performance.now(),duration:intro?1450:850,from:{...view}};
    } else {
      transition=null;
      view={...views[mode]};
    }
    syncControl();
    schedule();
  }
  function stopDemo() {
    playing=false;
    play.setAttribute("aria-pressed","false");
    syncControl();
    schedule();
  }
  play.addEventListener("click",()=>{
    if(playing) {
      stopDemo();
      choose(mode);
      return;
    }
    playing=true;
    play.setAttribute("aria-pressed","true");
    elapsed=0;
    choose(0);
    if(innerWidth<850) stage.scrollIntoView({block:"center",behavior:motion.matches?"instant":"smooth"});
  });
  buttons.forEach((btn,i)=>btn.addEventListener("click",()=>{stopDemo();choose(i)}));
  pins.forEach((pin,i)=>pin.addEventListener("click",()=>{
    const old=selected;
    closePin();
    if(old===i) return;
    selected=i;
    pin.setAttribute("aria-expanded","true");
    popup.querySelector("div").replaceChildren($("#"+pin.dataset.part).content.cloneNode(true));
    popup.hidden=false;
    draw();
  }));
  $(".pin-info button").addEventListener("click",()=>{pins[selected]?.focus();closePin()});
  document.addEventListener("click",event=>{
    if(!event.target.closest(".pin,.pin-info")) closePin();
  });
  function magnify(change) {
    stopDemo();
    closePin();
    zoom=clamp(zoom+change,.75,1.6);
    schedule();
  }
  $(".zoom-in").addEventListener("click",()=>magnify(.2));
  $(".zoom-out").addEventListener("click",()=>magnify(-.2));
  $(".reset").addEventListener("click",()=>{stopDemo();choose(mode)});
  function rotate(dx,dy) {
    view.yaw+=dx;
    view.pitch=clamp(view.pitch+dy,-1.46,1.46);
    schedule();
  }
  canvas.addEventListener("pointerdown",e=>{
    if(dragging || e.button!==0) return;
    stopDemo();
    closePin();
    if(transition) { view={...views[mode]}; transition=null; }
    dragging={x:e.clientX,y:e.clientY,id:e.pointerId};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove",e=>{
    if(dragging?.id!==e.pointerId) return;
    const scale=4/stage.clientWidth;
    rotate((e.clientX-dragging.x)*scale,(e.clientY-dragging.y)*scale);
    dragging.x=e.clientX;
    dragging.y=e.clientY;
  });
  canvas.addEventListener("lostpointercapture",()=>{dragging=null;schedule()});
  canvas.addEventListener("keydown",e=>{
    const arrows={ArrowLeft:[-.16,0],ArrowRight:[.16,0],ArrowUp:[0,-.12],ArrowDown:[0,.12]};
    if(!Object.hasOwn(arrows,e.key)) return;
    e.preventDefault();
    stopDemo();
    closePin();
    if(transition) { view={...views[mode]}; transition=null; }
    rotate(...arrows[e.key]);
  });
  function useStill() {
    renderer=null;
    transition=null;
    stage.classList.remove("live");
    choose(mode);
  }
  canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();useStill()});
  const model=readAssembly().catch(error=>{console.warn(error);return null});
  async function init() {
    const assembly=await model;
    if (!assembly) return useStill();
    try { renderer=createRenderer(canvas,assembly); } catch(error) { console.warn(error); }
    if(!renderer) return useStill();
    stage.classList.add("live");
    if(!motion.matches) {view.yaw-=.85;view.pitch+=.18}
    choose(mode,true);
  }
  canvas.addEventListener("webglcontextrestored",init);
  new ResizeObserver(schedule).observe(stage);
  new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    if(visible) { previous=0; schedule(); }
  }).observe(stage);
  document.addEventListener("visibilitychange",()=>{previous=0;schedule()});
  motion.addEventListener("change",()=>{stopDemo();choose(mode)});
  init();

  const hero=$(".exhibition");
  const expand=$(".expand");
  function fullView(on) {
    if(playing) { stopDemo(); choose(mode); }
    hero.classList.toggle("expanded",on);
    document.body.classList.toggle("fixed",on);
    expand.setAttribute("aria-pressed",on);
    expand.title=on?expand.dataset.exit:expand.dataset.enter;
    expand.setAttribute("aria-label",expand.title);
    if(!on) hero.scrollIntoView({behavior:"instant"});
    closePin();
  }
  expand.dataset.enter=expand.title;
  expand.addEventListener("click",()=>fullView(!hero.classList.contains("expanded")));
  const language=$(".languages");
  const menu=$(".menu");
  const nav=$("header nav");
  function toggleMenu(state) {
    menu.setAttribute("aria-expanded",state);
    nav.classList.toggle("open",state);
  }
  menu.addEventListener("click",()=>toggleMenu(!nav.classList.contains("open")));
  document.addEventListener("click",event=>{
    if(!language.contains(event.target)) language.open=false;
    if(!menu.contains(event.target)) toggleMenu(false);
  });
  const navItems=[...nav.querySelectorAll("a")];
  function markSection() {
    const bottom=scrollY+innerHeight>=document.documentElement.scrollHeight-3;
    const current=bottom ? navItems.at(-1) : navItems.filter(link=>$(link.hash).getBoundingClientRect().top<=innerHeight*.36).at(-1);
    navItems.forEach(link=>link.classList.toggle("current",link===current));
  }
  window.addEventListener("scroll",markSection,{passive:true});
  markSection();
  const lightbox=$("dialog");
  const photos=[...document.querySelectorAll(".photo")];
  let photo=0;
  function showPhoto(index) {
    photo=(index+photos.length)%photos.length;
    const source=photos[photo].querySelector("img");
    lightbox.querySelector("img").src=source.src;
    lightbox.querySelector("img").alt=source.alt;
    lightbox.querySelector("p").textContent="0"+(photo+1)+" / 04    "+source.alt;
  }
  photos.forEach((button,i)=>button.addEventListener("click",()=>{
    showPhoto(i);
    lightbox.showModal();
  }));
  $(".previous").addEventListener("click",()=>showPhoto(photo-1));
  $(".next").addEventListener("click",()=>showPhoto(photo+1));
  $(".close").addEventListener("click",()=>lightbox.close());
  lightbox.addEventListener("click",e=>{if(e.target===lightbox) lightbox.close()});
  document.addEventListener("keydown",e=>{
    if (lightbox.open) {
      if(e.key==="ArrowLeft") showPhoto(photo-1);
      if(e.key==="ArrowRight") showPhoto(photo+1);
      return;
    }
    if(e.key==="Escape") {
      if(selected!==-1) { pins[selected].focus(); closePin(); }
      else if(hero.classList.contains("expanded")) fullView(false);
      language.open=false;
      toggleMenu(false);
    }
  });
})();
