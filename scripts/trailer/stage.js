const canvas = document.querySelector('#stage')
const c = canvas.getContext('2d', { alpha: false })
const bg = document.createElement('canvas')
bg.width = 1920; bg.height = 1080
let image, zoom = 1, x = 960, y = 521, vz = 0, vx = 0, vy = 0
const smooth = t => (t = Math.max(0,Math.min(1,t)), t*t*(3-2*t))

async function prepare(font) {
  const face = await new FontFace('Turaen Sans', `url(data:font/woff2;base64,${font})`).load()
  document.fonts.add(face)
  const b = bg.getContext('2d')
  b.fillStyle = '#f5f5f7'; b.fillRect(0,0,1920,1080)
  for (const [cx,cy,r,color] of [[230,120,1200,'#fffcf5'],[1660,900,1200,'#dedfe7'],[1100,40,850,'#ffffff']]) {
    const gradient = b.createRadialGradient(cx,cy,0,cx,cy,r)
    gradient.addColorStop(0,color); gradient.addColorStop(1,color+'00')
    b.fillStyle = gradient; b.fillRect(0,0,1920,1080)
  }
  const noise = document.createElement('canvas'); noise.width = noise.height = 128
  const n = noise.getContext('2d'), pixels = n.createImageData(128,128)
  let seed = 81
  for (let i=0;i<pixels.data.length;i+=4) {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0
    const shade = seed >>> 24
    pixels.data.set([shade,shade,shade,7],i)
  }
  n.putImageData(pixels,0,0)
  b.fillStyle = b.createPattern(noise,'repeat'); b.fillRect(0,0,1920,1080)
}
function plate(left,top,w,h,r,fill) {
  c.beginPath(); c.roundRect(left,top,w,h,r); c.fillStyle=fill; c.fill()
}
function label(text,cx,cy,size,align='center',ink='#0a0a0a') {
  c.font = `${size}px "Turaen Sans", sans-serif`; c.fillStyle=ink; c.textAlign=align; c.textBaseline='middle'; c.fillText(text,cx,cy)
}
function glass(left,top,w,h,r) {
  c.save()
  c.shadowColor='rgba(24,25,34,.12)'; c.shadowBlur=28; c.shadowOffsetY=7
  plate(left,top,w,h,r,'rgba(253,253,253,.94)')
  c.restore()
  c.lineWidth=1.4; c.strokeStyle='rgba(255,255,255,.95)'; c.stroke()
}
async function paint(name,p,frame,encoded) {
  if (encoded) {
    const next = new Image()
    next.src='data:image/jpeg;base64,'+encoded
    await next.decode(); image=next
  }
  const poses = { welcome:[1,960,516], typing:[1.015,960,515], read:[1.15,977,511], failed:[1.18,984,513], diff:[1.22,969,504], passed:[1.18,946,501], plan:[1.17,846,515], wide:[1,960,516], outro:[1,960,516] }
  const [tz,tx,ty] = poses[name]
  // Fixed-step damped spring: motion is independent of capture and encoder latency.
  vz=(vz+(tz-zoom)*.013)*.827; vx=(vx+(tx-x)*.013)*.827; vy=(vy+(ty-y)*.013)*.827
  zoom+=vz; x+=vx; y+=vy
  c.drawImage(bg,0,0)
  const w=1536*zoom,h=w*image.naturalHeight/image.naturalWidth
  const left=x-w/2,top=y-h/2
  c.save()
  c.shadowColor='rgba(33,31,42,.20)'; c.shadowBlur=46; c.shadowOffsetY=21
  plate(left-2,top-2,w+4,h+4,19,'#ffffff'); c.restore()
  c.save(); c.beginPath(); c.roundRect(left,top,w,h,17); c.clip()
  c.imageSmoothingQuality='high'; c.drawImage(image,left,top,w,h); c.restore()
  if (name==='welcome' || name==='diff') {
    const opening=name==='welcome'
    const a=Math.min(smooth(p/.13),smooth((1-p)/.15))
    c.save(); c.globalAlpha=a
    const line=opening?'Turaen — Autonomous Engineering for Windows':'Local-first execution. Cloud reasoning.'
    const textSize=opening?34:28
    c.font=`${textSize}px "Turaen Sans"`; const width=c.measureText(line).width+70
    const top=958+14*(1-a)
    glass(960-width/2,top,width,75,26); label(line,960,top+37,textSize)
    c.restore()
  }
  if(name==='outro'){
    const a=smooth(p/.24)
    c.save(); c.globalAlpha=a; c.drawImage(bg,0,0)
    const top=398+(1-a)*14
    glass(660,top,600,275,44)
    c.save(); c.translate(916,top+18); c.scale(.17,.17); c.lineWidth=76; c.lineCap='round'; c.strokeStyle='#0a0a0a'
    c.beginPath(); c.moveTo(112,348); c.bezierCurveTo(138,282,163,168,256,168); c.bezierCurveTo(349,168,374,282,400,348); c.stroke(); c.restore()
    label('Turaen',960,top+133,68)
    label('Available on Microsoft Store',960,top+211,28,'center','#41444a'); c.restore()
  }
  return canvas.toDataURL('image/jpeg',.95).split(',')[1]
}
