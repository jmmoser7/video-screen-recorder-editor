const ratio=Number(new URLSearchParams(location.search).get('ratio'));
let start=null,rect=null;
const box=document.querySelector('#box'),shade=document.querySelector('#shade');
addEventListener('pointerdown',e=>{if(e.button!==0)return;start={x:e.clientX,y:e.clientY};document.body.setPointerCapture(e.pointerId);});
addEventListener('pointermove',e=>{
  if(!start)return;
  const dx=e.clientX-start.x,dy=e.clientY-start.y,sx=dx<0?-1:1,sy=dy<0?-1:1;
  let w=Math.abs(dx),h=Math.abs(dy);
  const maxW=sx<0?start.x:innerWidth-start.x,maxH=sy<0?start.y:innerHeight-start.y;
  if(ratio){w=Math.min(Math.max(w,h*ratio),maxW,maxH*ratio);h=w/ratio;}
  else {w=Math.min(w,maxW);h=Math.min(h,maxH);}
  rect={x:sx<0?start.x-w:start.x,y:sy<0?start.y-h:start.y,width:w,height:h};
  shade.style.display='none';box.style.display='block';
  Object.assign(box.style,{left:rect.x+'px',top:rect.y+'px',width:w+'px',height:h+'px'});
  document.querySelector('#label').textContent=`${Math.round(w*devicePixelRatio)} × ${Math.round(h*devicePixelRatio)} px`;
});
addEventListener('pointerup',()=>{if(rect&&rect.width>=16&&rect.height>=16)window.framebox.selected(rect);else {start=null;rect=null;box.style.display='none';shade.style.display='block';}});
addEventListener('keydown',e=>{if(e.key==='Escape')window.framebox.cancelSelection();});
