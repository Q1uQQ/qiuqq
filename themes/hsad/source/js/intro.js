/*! QIUblog · 星月夜。所有图形由本地 Canvas 笔触与透明色层绘制。 */
(function () {
  'use strict';

  var overlay = document.getElementById('intro');
  if (!overlay) return;

  var canvas = document.getElementById('intro-canvas');
  var root = document.documentElement;
  var KEY = 'qiublog.intro.seen';

  var params = (function () {
    try { return new URLSearchParams(location.search); } catch (e) { return { get: function () { return null; } }; }
  })();
  var force = params.get('intro');

  var finished = false;
  const events = new AbortController();
  function finish() {
    events.abort();
    if (finished) return;
    finished = true;
    root.classList.remove('intro-active');
    root.classList.add('intro-done');
    overlay.style.display = 'none';
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
  }

  var seen = false;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  if (force === '0' || reduce || (seen && force !== '1') || !canvas || !canvas.getContext) {
    finish();
    return;
  }

  var ctx = canvas.getContext('2d');
  if (!ctx) { finish(); return; }

  root.classList.add('intro-active');

  /* ---------------- 时间轴 ---------------- */
  const T_FREEZE=4630, CURTAIN_MS=1080;
  let W,H,DPR,freeze,curtain=false,startTime;
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }
  function easeInOutSine(p) { return -(Math.cos(Math.PI * p) - 1) / 2; }

  function rng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  // 每笔以弦中点、方向和曲率保存。沿切线积分得到轨迹，末段才卷曲。
  const {sin, cos, PI, hypot} = Math;
  let rand, unit, layers, paper, sky;
  const pick = colors => colors[Math.floor(rand()*colors.length)];
  const ocean = ['#11356f','#347abb','#2365a3','#488fbd','#0b2354','#5aa5c0','#1c488f'];
  const foam = ['#57abbf','#a0d7ce','#adddda','#629ecd','#3779af','#d4e3bd','#ffdb79'];
  const gold = ['#ffbb35','#ffde61','#fff5b1','#fffad8','#e99a2d'];
  function layer(at, rise=0) {
    const part = {at,rise,spread:580,duration:1410,lines:[],shapes:[]};
    layers.push(part);
    return part;
  }
  function line(part,x,y,X,Y,bow,width,color,alpha) {
    const dx=X-x, dy=Y-y, length=hypot(dx,dy);
    if (length<.1) return;
    const cx=(X+x)/2, cy=(Y+y)/2;
    let theta=Math.atan2(dy,dx);
    if (rand()<.5) { theta+=PI; bow=-bow; }
    const turn=(rand()-.5)*.42;
    // 反向沿圆弧退至画外，整支笔（包括笔尖）都要越过边界。
    let distance=0;
    const margin=length/2+Math.abs(bow)+width*2+4;
    if (!part.rise) {
      const a=theta+turn/2, scale=Math.abs(turn)<.001?1:2*sin(turn/2)/turn;
      const ux=cos(a)*scale, uy=sin(a)*scale;
      distance=Math.max(0, Math.min((ux>0?cx+margin:cx-W-margin)/ux,
                                    (uy>0?cy+margin:cy-H-margin)/uy));
    }
    part.lines.push({cx,cy,theta,turn,distance,length,bow,width,color,alpha,
      start:part.at+rand()*(part.rise?180:part.spread),duration:part.rise?1390:part.duration+rand()*390});
  }
  function polygon(part,pts,color) {
    const path=new Path2D();
    pts.forEach(([x,y],i)=>i?path.lineTo(x,y):path.moveTo(x,y));
    path.closePath();
    part.shapes.push({path,color});
  }
  function wash(part,x,y,r,c) {
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,c+'ee'); g.addColorStop(.42,c+'70'); g.addColorStop(1,c+'00');
    const path=new Path2D(); path.arc(x,y,r,0,2*PI);
    part.shapes.push({path,color:g});
  }

  // 穿越天际的风带。沿样条的法线分层铺色，短笔触彼此交错。
  function ribbon(part,points,width,count) {
    const bandH=Math.min(H,W*1.06);
    const knots=points.map(([x,y])=>[x*W,.335*H+(y-.335)*bandH]);
    const last=knots.length-1;
    function sample(t) {
      const i=Math.min(last-1,Math.max(0,Math.floor(t))), u=t-i;
      const a=knots[Math.max(i-1,0)],b=knots[i],c=knots[i+1],d=knots[Math.min(i+2,last)];
      return [0,1].map(k=>b[k]+.5*u*(c[k]-a[k]+u*(2*a[k]-5*b[k]+4*c[k]-d[k]+u*(3*(b[k]-c[k])+d[k]-a[k]))));
    }
    for(let i=0;i<count;i++){
      const t=rand()*last, [x,y]=sample(t), [x1,y1]=sample(t+.015);
      const a=Math.atan2(y1-y,x1-x), z=rand()*2-1;
      const offset=z*width*Math.min(1,W*1.25/H)*(1-.73*t/last)*(1+.19*sin(3*t));
      const len=unit*(4+rand()*23)*(1-.58*t/last);
      const X=x-offset*sin(a),Y=y+offset*cos(a);
      const tone=Math.abs(z+.24*sin(t*2))<.39?foam:ocean;
      line(part,X-len*cos(a),Y-len*sin(a),X+len*cos(a),Y+len*sin(a),
        unit*(rand()-.4)*4,unit*(.8+rand()*4),pick(tone),.39+rand()*.46);
    }
  }
  function buildAll() {
    rand=rng(17089); layers=[];
    unit=Math.max(.51,Math.min(W/880,H/560));
    const mobile=W<H*.86, u=unit;
    const air=layer(380); air.duration=1210;
    for(let i=0;i<1750;i++){
      const x=rand()*W,y=rand()*H*.79;
      const a=.32*sin(x/W*9+y/H*4)+.21*cos(y/H*21);
      const len=(5+rand()*38)*u;
      line(air,x,y,x+len*cos(a),y+len*sin(a),u*(rand()-.5)*5,
        (.6+rand()*4)*u,pick(ocean),.15+rand()*.37);
    }
    const wind=layer(840);
    ribbon(wind,[[-.08,.37],[.10,.40],[.25,.31],[.34,.21],[.45,.19],[.52,.285],
      [.49,.387],[.393,.397],[.365,.312],[.411,.268],[.457,.301],[.437,.341],[.412,.32]],.051*H,1280);
    ribbon(wind,[[.16,.44],[.33,.44],[.49,.415],[.59,.30],[.66,.26],[.739,.31],
      [.73,.389],[.658,.412],[.624,.355],[.669,.318],[.693,.35],[.674,.36]],.032*H,840);
    ribbon(wind,[[1.08,.29],[.91,.36],[.81,.45],[.73,.49],[.64,.47],[.58,.433]],.018*H,240);
    const lights=layer(1890); lights.spread=370; lights.duration=1140;
    const bodies=[[.07,.17,18],[.254,.106,21],[.327,.15,8],[.468,.073,13],[.575,.173,22],
      [.698,.099,13],[.798,.235,8],[.938,.431,16],[.269,.536,24],[.071,.519,9],[.88,.148,43]];
    for(const [px,py,size] of bodies){
      const moon=size===43;
      const x=(mobile && moon ? .845 : px)*W,y=(mobile && py>.5?py-.056:py)*H;
      const r=size*u*(mobile ? .88 : 1);
      if(mobile && px===.798) continue;
      wash(lights,x,y,2.55*r,'#ffce55');
      wash(lights,x,y,r,moon?'#d79721':'#fff090');
      for(let i=0;i<(moon?380:130);i++){
        const a=rand()*PI*2,rad=r*(.08+rand()*1.64);
        if(moon && rad<r*.86) continue;
        const angle=.12+rand()*.72;
        const arc=rad*angle;
        const warm=rad<r*.78 || rand()<.26;
        line(lights,x+rad*cos(a),y+rad*sin(a),x+rad*cos(a+angle),y+rad*sin(a+angle),
          -arc*angle*.24,(.7+rand()*2.6)*u,pick(warm?gold:foam),.32+rand()*.54);
      }
      if(moon) {
        const path=new Path2D();
        path.moveTo(x-r*.38,y-r*.74);
        path.bezierCurveTo(x+r*1.12,y-r*.83,x+r*.88,y+r*.93,x-r*.61,y+r*.63);
        path.bezierCurveTo(x+r*.22,y+r*.46,x+r*.34,y-r*.39,x-r*.38,y-r*.74);
        const core=ctx.createRadialGradient(x,y,0,x,y,r);
        core.addColorStop(0,'#487999');core.addColorStop(.73,'#60868b');core.addColorStop(1,'#b7ad5e00');
        const disk=new Path2D();disk.arc(x,y,r,0,2*PI);
        lights.shapes.push({path:disk,color:core},{path,color:'#ffe251'});
        for(let i=0;i<42;i++){
          const v=rand()*1.8-.96,t=v+.09+rand()*.23;
          const a0=PI*v*.48,a1=PI*t*.48;
          const rad=r*(.48+.26*rand());
          line(lights,x-r*.24+rad*cos(a0),y+rad*sin(a0),x-r*.24+rad*cos(a1),y+rad*sin(a1),-1,u*1.6,pick(gold),.7);
        }
      } else {
        wash(lights,x,y,.62*r,'#fffadc');
        const core=new Path2D();core.arc(x,y,r*(.14+rand()*.17),0,2*PI);
        lights.shapes.push({path:core,color:'#fffbc9'});
      }
    }
    landscape(u,mobile);
  }
  function landscape(u,mobile) {
    const ridge=(x,n)=>H*(.706+n*.072+.032*sin(9*x+n*2)+.012*cos(29*x+n)+.006*sin(67*x)-.105*Math.pow(x,5));
    for(let n=0;n<3;n++){
      const hill=layer(1400+160*n,H*.52);
      const pts=Array.from({length:141},(_,i)=>[W*i/140,ridge(i/140,n)]);
      polygon(hill,pts.concat([[W,H],[0,H]]),['#295792','#153968','#0e2445'][n]);
      for(let i=0;i<520;i++){
        const x=rand(),end=x+u*(4+rand()*35)/W,dy=rand()**2*H*.16;
        line(hill,x*W,ridge(x,n)+dy,end*W,ridge(end,n)+dy,(rand()-.5)*4*u,
          u*(.8+rand()*3),pick(dy<2?foam:ocean),(.24+rand()*.46)/(1+n*.55));
      }
    }
    const town=layer(1810,H*.48);
    function house(x,y,w,h,church){
      const roof=y-h, tip=roof-w*(church ? 2.4 : .46),peak=x+w*.38;
      polygon(town,[[x-w*.52,y+h*.13],[x+.22*w,y-h*.4],[x+w*1.48,y+h*.08],[x+w*.38,y+h*.36]],'#102744');
      polygon(town,[[x,y],[x,roof],[peak,tip],[x+w,roof],[x+w,y]],pick(['#48627b','#264262','#57707a','#203657']));
      polygon(town,[[x-w*.1,roof],[peak,tip],[x+w*.69,tip+w*.08],[x+w*1.1,roof]],church?'#081a38':pick(['#10213b','#26345a','#54392c']));
      line(town,x,roof,peak,tip,0,u*1.25,'#94aec6',.85);
      for(let j=0;j<3;j++){
        const a=x+w*(.18+.29*j);
        line(town,a,roof+h*.33,a,roof+h*.64,0,w*.13,rand()<.46?pick(gold):'#081933',.94);
      }
    }
    for(let i=0;i<48;i++){
      const x=(.245+.70*rand())*W;
      house(x,H*(.799+i*.0022+.021*sin(x/W*13))+rand()*u*6,u*(9+rand()*21),u*(5+rand()*14),false);
    }
    house(.665*W,.852*H,17*u,42*u,true);
    house(.68*W,.858*H,45*u,23*u,false);
    const ground=layer(2000,H*.27);
    polygon(ground,[[0,H*.92],[W*.28,H*.86],[W*.52,H*.935],[W*.79,H*.89],[W,H*.83],[W,H],[0,H]],'#071932');
    for(let i=0;i<320;i++){
      const x=rand()*W,y=H*(.9+rand()*.12+.027*sin(x/W*10));
      line(ground,x,y,x+rand()*42*u,y-u*5,3*u,u*(1+rand()*4),pick(ocean),.31);
    }
    const tree=layer(1960,H*1.04);
    for(const [base,top,w] of [[.087,.56,.065],[.21,.47,.053],[.13,.315,.049],[.164,.071,.063],[.18,.39,.056],[.119,.63,.078]]){
      const phase=rand()*PI*2;
      function point(q,side){
        const radius=w*W*(.04+q**.84)*(.92+.1*sin(24*q+phase));
        return [W*(base+.009*sin(q*16+phase)+.004*cos(q*31)+.017*(1-q))+side*radius,
          H*(top+q*(1.08-top))];
      }
      const left=[],right=[];
      for(let j=0;j<=75;j++){left.push(point(j/75,-1));right.push(point(j/75,1));}
      polygon(tree,left.concat(right.reverse()),'#071c22');
      for(let j=0;j<192;j++){
        const q=rand(),side=rand()*2-1;
        const [x,y]=point(q,side),[X,Y]=point(q+rand()*.14,side);
        line(tree,x,y,X,Y,(rand()-.5)*6*u,(.6+rand()*3.7)*u,
          pick(side>.91?['#9a9549','#518284','#38604b']:['#031324','#0d3840','#295043','#07151b','#345746']),.35+rand()*.55);
      }
    }
  }

  function resize(){
    backdrop=null;
    W=innerWidth; H=innerHeight;
    DPR=Math.min(devicePixelRatio||1,2,Math.sqrt(4200000/(W*H)));
    canvas.width=Math.round(W*DPR); canvas.height=Math.round(H*DPR);
    ctx.setTransform(DPR,0,0,DPR,0,0);
    sky=ctx.createLinearGradient(0,0,0,H);
    ['#061841','#15488f','#15549a','#52a7bd','#152f58'].forEach((c,i)=>sky.addColorStop(i/4,c));
    buildAll();
    const tile=document.createElement('canvas');
    tile.width=tile.height=160;
    const g=tile.getContext('2d'), data=g.createImageData(160,160);
    for(let i=0;i<data.data.length;i+=4){
      data.data[i]=data.data[i+1]=data.data[i+2]=rand()<.5?0:255;
      data.data[i+3]=rand()*19;
    }
    g.putImageData(data,0,0);
    paper=ctx.createPattern(tile,'repeat');
  }

  // 缓存已落定的天空，山峦和树木进场时无需逐帧重画数千笔。
  let backdrop;
  function paint(t){
    ctx.globalAlpha=1;
    ctx.fillStyle='#000';ctx.fillRect(0,0,W,H);
    ctx.globalAlpha=easeInOutSine(clamp01(t/1170));
    ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
    ctx.lineCap='round';
    if(backdrop) ctx.drawImage(backdrop,0,0,W,H);
    for(const part of layers){
      if(!part.rise && backdrop) continue;
      if(part.rise && !backdrop && t>=3820 && t<T_FREEZE-1){
        backdrop=document.createElement('canvas');
        backdrop.width=canvas.width; backdrop.height=canvas.height;
        backdrop.getContext('2d').drawImage(canvas,0,0);
      }
      if(t<part.at)continue;
      const lift=part.rise*(1-easeInOutSine(clamp01((t-part.at)/1570)));
      ctx.save();
      ctx.translate(0,lift);
      ctx.globalAlpha=easeInOutSine(clamp01((t-part.at-(part.rise?340:960))/920));
      for(const shape of part.shapes){ctx.fillStyle=shape.color;ctx.fill(shape.path);}
      for(const s of part.lines){
        if(t<s.start)continue;
        const p=clamp01((t-s.start)/s.duration);
        const k=1-easeInOutSine(p), a=s.turn*k;
        const d=s.distance*k*(Math.abs(a)<.001?1:2*sin(a/2)/a);
        const x=s.cx-d*cos(s.theta+a/2), y=s.cy-d*sin(s.theta+a/2);
        const dx=cos(s.theta+a),dy=sin(s.theta+a),l=s.length/2;
        const bend=s.bow*easeInOutSine(clamp01((p-.53)/.47));
        ctx.beginPath();
        ctx.moveTo(x-l*dx,y-l*dy);
        ctx.quadraticCurveTo(x-bend*dy,y+bend*dx,x+l*dx,y+l*dy);
        ctx.strokeStyle=s.color;
        if(s.width>2.5 && !part.rise){
          ctx.globalAlpha=s.alpha*.2;
          ctx.lineWidth=s.width*2.35;
          ctx.stroke();
        }
        ctx.lineWidth=s.width;
        ctx.globalAlpha=s.alpha;
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha=clamp01(t/1100);
    ctx.fillStyle=paper;ctx.fillRect(0,0,W,H);
    const shade=ctx.createRadialGradient(W*.5,H*.39,0,W*.5,H*.39,hypot(W,H)*.59);
    shade.addColorStop(0,'#00102a00');shade.addColorStop(.54,'#00102a10');shade.addColorStop(1,'#000518b8');
    ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
    ctx.globalAlpha=1;
  }

  var SERIF = '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, "Songti SC", "STSong", "SimSun", serif';

  // 手动字距：canvas 的 letterSpacing 兼容性不一，逐字排更稳
  function drawSpaced(g, text, cx, y, spacing) {
    var chars = Array.from(text);
    var widths = [];
    var total = 0;
    for (var i = 0; i < chars.length; i++) {
      widths[i] = g.measureText(chars[i]).width;
      total += widths[i];
    }
    total += spacing * (chars.length - 1);
    var x = cx - total / 2;
    g.textAlign = 'left';
    for (var j = 0; j < chars.length; j++) {
      g.fillText(chars[j], x, y);
      x += widths[j] + spacing;
    }
  }

  function paintTitle(t) {
    // 最后一层笔触落定后浮出题字。
    var p = clamp01((t - 3540) / 1000);
    if (p <= 0) return;
    var a = easeOutCubic(p);

    var titleSize = Math.max(30, Math.min(78,H*.098,W*.106));
    var subSize = Math.max(12,Math.min(18,titleSize*.31));
    var cx = W * 0.5;
    var titleY = H * 0.586;                 // 略低于画面中线
    var subY = titleY + titleSize * .76;

    ctx.save();
    ctx.globalAlpha = a;

    // 字后面的柔光，保证在深蓝上也能读清
    var glow = ctx.createRadialGradient(cx, titleY - titleSize * 0.15, 0,
      cx, titleY - titleSize * 0.15, Math.max(W * 0.42, titleSize * 7));
    glow.addColorStop(0, 'rgba(3, 12, 24, 0.62)');
    glow.addColorStop(0.55, 'rgba(3, 12, 24, 0.16)');
    glow.addColorStop(1, 'rgba(3, 12, 24, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 主标题
    ctx.font = '600 ' + titleSize + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(2, 10, 20, 0.55)';
    ctx.shadowBlur = titleSize * 0.42;
    ctx.shadowOffsetY = titleSize * 0.06;
    ctx.fillStyle = 'rgba(250, 246, 232, 0.96)';
    drawSpaced(ctx, 'QIUblog', cx, titleY, titleSize*.045);

    // 副题
    ctx.shadowBlur = subSize * 0.8;
    ctx.shadowOffsetY = subSize * 0.1;
    ctx.font = '400 ' + subSize + 'px ' + SERIF;
    ctx.fillStyle = 'rgba(246, 238, 214, 0.98)';
    drawSpaced(ctx, '挟星镌云，扶摇荫凉', cx, subY, subSize * 0.42);

    ctx.restore();
  }

  /* ---------------- 幕布 ---------------- */
  function beginCurtain() {
    if (curtain) return;
    curtain = true;
    if (!freeze) freeze = document.createElement('canvas');
    freeze.width = canvas.width;
    freeze.height = canvas.height;
    freeze.getContext('2d').drawImage(canvas, 0, 0);
    overlay.style.background = 'transparent';
    root.classList.add('intro-exit');
  }

  function paintCurtain(p) {
    var off = easeInOutSine(clamp01(p)) * (W * 0.505);
    var halfW = W / 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var halfPx = Math.floor(freeze.width / 2);
    ctx.drawImage(
      freeze, 0, 0, halfPx, freeze.height,
      Math.round(-off * DPR), 0, Math.round(halfPx), Math.round(freeze.height)
    );
    ctx.drawImage(
      freeze, halfPx, 0, freeze.width - halfPx, freeze.height,
      Math.round((halfW + off) * DPR), 0, Math.round(freeze.width - halfPx), Math.round(freeze.height)
    );
    // 只在拉幕时给两条内缘加薄薄的金色反光。
    const edge = off * DPR;
    ctx.globalAlpha = .64 * sin(PI*p);
    for (const side of [-1,1]) {
      const x = halfPx + side*edge;
      const glint = ctx.createLinearGradient(x,0,x+side*24*DPR,0);
      glint.addColorStop(0,'#ffe5a1');
      glint.addColorStop(.09,'#f5c77760');
      glint.addColorStop(1,'#f5c77700');
      ctx.fillStyle = glint;
      ctx.fillRect(x,0,side*24*DPR,canvas.height);
    }
    ctx.globalAlpha=1;
  }

  function drawFrame(t) {
    ctx.clearRect(0, 0, W, H);
    paint(t);
    paintTitle(t);
  }

  /* ---------------- 状态机：播放 → 定格 → 点击拉幕 → 完成 ---------------- */
  var state = 'playing';
  var curtainStart = 0;
  var hintEl = overlay.querySelector('.intro__hint');

  function setHint(text, ready) {
    if (!hintEl) return;
    hintEl.textContent = text;
    if (ready) hintEl.classList.add('is-ready');
    else hintEl.classList.remove('is-ready');
  }

  // 播放结束：停在画面上，等用户点击
  function freezeNow() {
    if (state !== 'playing') return;
    state = 'frozen';
    drawFrame(Math.max(T_FREEZE - 1, 0));
    overlay.classList.add('intro--ready');
    setHint('点击进入', true);
  }

  function startCurtain() {
    if (state !== 'frozen') return;
    state = 'curtain';
    backdrop = null;
    beginCurtain();
    setHint('', false);
    curtainStart = performance.now();
    requestAnimationFrame(curtainFrame);
  }

  function curtainFrame(now) {
    if (finished) return;
    var p = (now - curtainStart) / CURTAIN_MS;
    if (p >= 1) {
      finish();
      layers = freeze = paper = sky = null;
      canvas.width = canvas.height = 1;
      return;
    }
    paintCurtain(p);
    requestAnimationFrame(curtainFrame);
  }

  function frame(now) {
    if (finished || state !== 'playing') return;

    var t = now - startTime;
    if (t < 0) t = 0;

    if (t >= T_FREEZE) { freezeNow(); return; }

    drawFrame(t);
    requestAnimationFrame(frame);
  }

  // 点击/按键：动画中先跳到定格；已定格则进入主界面
  function onTap(event) {
    if (finished || state==='curtain') return;
    if (event.type==='wheel' && state!=='playing') return;
    if (event.type==='keydown' && (event.repeat || !['Enter',' ','Escape'].includes(event.key))) return;
    if (state === 'playing') { freezeNow(); return; }
    if (state === 'frozen') { startCurtain(); }
  }

  setHint('点击跳至定格', false);

  resize();
  window.addEventListener('resize', function () {
    if (finished || state === 'curtain') return;
    if (W===innerWidth && H===innerHeight) return;
    resize();
    if (state === 'frozen') drawFrame(Math.max(T_FREEZE - 1, 0));
  }, {signal:events.signal});
  ['click', 'keydown', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, onTap, { passive: true, signal: events.signal });
  });

  startTime = performance.now();
  window.__introAlive = true;
  requestAnimationFrame(frame);
})();
