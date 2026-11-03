export const tasa=s=>{if(typeof s==='number')return s;const [a,b=1]=String(s||0).split('/').map(Number);return b?a/b:0;};
export function medirCalidad(d){const v=d.streams?.find(s=>s.codec_type==='video')||{};return {codec:v.codec_name,ancho:v.width,alto:v.height,fps:tasa(v.avg_frame_rate||v.r_frame_rate),bitrate:Number(v.bit_rate||d.format?.bit_rate||0),pixel:v.pix_fmt,transferencia:v.color_transfer,primarias:v.color_primaries};}
// Software para no ocupar la GPU compartida. No hay modo de menor calidad.
export function codecMaximo(v={}, {mac=false}={}){
 if(v.codec_name&&!['h264','hevc'].includes(v.codec_name))throw Error('La exportación conserva H.264 o HEVC. Este codec requiere un exportador compatible: '+v.codec_name);
 const hevc=v.codec_name==='hevc',bitrate=Math.max(50000000,Number(v.bit_rate||0));
 if(mac)return ['-c:v',hevc?'hevc_videotoolbox':'h264_videotoolbox','-b:v',String(bitrate),'-allow_sw','1',...(hevc?['-tag:v','hvc1']:[])];
 const colores=[['colorprim',v.color_primaries],['transfer',v.color_transfer],['colormatrix',v.color_space]].filter(([,s])=>s&&s!=='unknown').map(([k,s])=>k+'='+s);
 return ['-c:v',hevc?'libx265':'libx264','-preset','slow','-crf','16','-threads','2',...(hevc?['-x265-params',['pools=none','frame-threads=2','log-level=error',...colores].join(':'),'-tag:v','hev1']:[])];
}
export function colorOriginal(v={}){return ['color_primaries','color_trc','colorspace'].flatMap((k,i)=>{const valor=v[['color_primaries','color_transfer','color_space'][i]];return valor&&valor!=='unknown'?['-'+k,valor]:[];});}
