async function render(config,fps){
  await ready;
  const show=config, n=Math.round(show.duration*fps);
  let chunks=[],failed;
  const encoder=new VideoEncoder({
    output(chunk){
      const bytes=new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);chunks.push(bytes);
    },
    error(e){failed=e}
  });
  const settings={codec:'avc1.640028',width:1080,height:1920,bitrate:11500000,
    framerate:fps,avc:{format:'annexb'},latencyMode:'realtime',hardwareAcceleration:'prefer-software'};
  if(!(await VideoEncoder.isConfigSupported(settings)).supported)throw Error('Chrome H.264 encoder unavailable');
  encoder.configure(settings);
  for(let i=0;i<n;i++){
    frame(i/fps,show);
    const video=new VideoFrame(canvas,{timestamp:Math.round(i*1e6/fps)});
    encoder.encode(video,{keyFrame:i%(fps*2)===0});video.close();
    if(encoder.encodeQueueSize>8)await new Promise(resolve=>encoder.ondequeue=resolve);
    if(failed)throw failed;
    if(i%120===0)console.log(`${i}/${n}`);
  }
  await encoder.flush();encoder.close();
  if(chunks.length!==n)throw Error(`Encoded ${chunks.length} of ${n}`);
  const link=document.createElement('a');link.download='frames.h264';
  link.href=URL.createObjectURL(new Blob(chunks));link.click();
  return n;
}

// Open index.html after rendering. A tap pauses or resumes the music video.
if(!location.search.includes('encode')){
  const music=new Audio('export/FewLines.m4a');
  music.loop=true;
  const shot=new URLSearchParams(location.search).get('shot');
  ready.then(()=>{
    function tick(){
      frame(music.currentTime,window.score);
      if(!music.paused) requestAnimationFrame(tick);
    }
    if(shot!==null){frame(Number(shot),window.score);return;}
    tick();
    music.onplay=tick;
    canvas.onclick=()=>music.paused?music.play():music.pause();
    canvas.onkeydown=e=>{
      if(e.key===' '||e.key==='Enter'){e.preventDefault();canvas.click();}
    };
  });
}
