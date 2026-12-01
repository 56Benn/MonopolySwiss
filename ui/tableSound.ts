const notes = {buy:[510,660,890],sell:[800,610,480],jail:[240,160,100],phone:[660,880,660],accepted:[590,760,990],rejected:[490,340,270],pay:[500,400],casino:[420,630,850],message:[880,1320],turn:[523,659,784],warn:[880,0,880],win:[523,659,784,1046],lose:[392,330,262]} as const;
export type Cue = keyof typeof notes | "roll" | "step" | "card" | "flip" | "chip" | "money";
let context:AudioContext|undefined, noise:AudioBuffer|undefined;
export function unlockSound(){try {context??=new AudioContext();if(context.state==="suspended")void context.resume().catch(()=>{});}catch{return;}}
function noiseBuffer(audio:AudioContext){
  return noise??=(()=>{const buffer=audio.createBuffer(1,audio.sampleRate*.4,audio.sampleRate),data=buffer.getChannelData(0);for(let index=0;index<data.length;index++)data[index]=Math.random()*2-1;return buffer;})();
}
function burst(audio:AudioContext,start:number,{gain,frequency,q,length}:{gain:number;frequency:number;q:number;length:number}){
  const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),level=audio.createGain();
  source.buffer=noiseBuffer(audio);filter.type="bandpass";filter.frequency.value=frequency;filter.Q.value=q;
  level.gain.setValueAtTime(gain,start);level.gain.exponentialRampToValueAtTime(.0001,start+length);
  source.connect(filter);filter.connect(level);level.connect(audio.destination);source.start(start,Math.random()*.3,length+.02);
  source.onended=()=>{source.disconnect();filter.disconnect();level.disconnect();};
}
/** Gefiltertes Rauschen mit weichem Einsatz und wanderndem Filter, z. B. eine über Filz gleitende Karte. */
function swish(audio:AudioContext,start:number,{gain,from,to,q,attack,length,type="bandpass"}:{gain:number;from:number;to:number;q:number;attack:number;length:number;type?:BiquadFilterType}){
  const source=audio.createBufferSource(),filter=audio.createBiquadFilter(),level=audio.createGain();
  source.buffer=noiseBuffer(audio);filter.type=type;filter.Q.value=q;filter.frequency.setValueAtTime(from,start);filter.frequency.exponentialRampToValueAtTime(to,start+length);
  level.gain.setValueAtTime(.0001,start);level.gain.exponentialRampToValueAtTime(gain,start+attack);level.gain.exponentialRampToValueAtTime(.0001,start+length);
  source.connect(filter);filter.connect(level);level.connect(audio.destination);source.start(start,Math.random()*.3,length+.02);
  source.onended=()=>{source.disconnect();filter.disconnect();level.disconnect();};
}
export function playSound(cue:Cue){
  if(!context || context.state!=="running")return;
  const audio=context,now=audio.currentTime;
  if(cue==="roll"){let at=now;for(let hit=0;hit<13;hit++){burst(audio,at,{gain:.5-hit*.03,frequency:1800+Math.random()*1600,q:3,length:.05});at+=.05+hit*.012+Math.random()*.03;}return;}
  if(cue==="step"){burst(audio,now,{gain:.22,frequency:700,q:4,length:.06});return;}
  if(cue==="card"){
    swish(audio,now,{gain:.2,from:6000,to:1800,q:.7,attack:.02,length:.16});
    burst(audio,now+.15,{gain:.32,frequency:520,q:1.4,length:.05});
    burst(audio,now+.152,{gain:.1,frequency:2600,q:2.5,length:.025});
    return;
  }
  if(cue==="flip"){swish(audio,now,{gain:.14,from:2400,to:5200,q:1.1,attack:.01,length:.07});burst(audio,now+.07,{gain:.22,frequency:1500,q:2,length:.03});return;}
  if(cue==="chip"){for(let index=0;index<5;index++)burst(audio,now+index*(.035+Math.random()*.02),{gain:.2-index*.025,frequency:2800+Math.random()*900,q:7,length:.035});return;}
  if(cue==="money"){for(let index=0;index<4;index++)burst(audio,now+index*.06,{gain:.18,frequency:5200+index*500,q:9,length:.09});return;}
  notes[cue].forEach((frequency,index)=>{if(!frequency)return;const start=now+index*.1,osc=audio.createOscillator(),gain=audio.createGain();osc.type=cue==="warn"?"square":"sine";osc.frequency.value=frequency;gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(cue==="warn"?.04:.075,start+.012);gain.gain.exponentialRampToValueAtTime(.0001,start+.18);osc.connect(gain);gain.connect(audio.destination);osc.start(start);osc.stop(start+.2);osc.onended=()=>{osc.disconnect();gain.disconnect();};});
}