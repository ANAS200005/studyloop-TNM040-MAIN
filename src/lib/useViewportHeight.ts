import {useEffect} from 'react'

/** Anpassar höjden när Safari visar verktygsfält eller tangentbord. */
export function useViewportHeight(){
 useEffect(()=>{
  const viewport=window.visualViewport
  let frame=0
  const timers:ReturnType<typeof setTimeout>[]=[]
  const measure=()=>{
    if(viewport && Math.abs(viewport.scale-1)>.01)return
    const root=document.documentElement,height=viewport?.height??window.innerHeight
    if(height<=0)return
    root.style.setProperty('--app-viewport-height',`${height}px`)
    root.style.setProperty('--app-viewport-top',`${Math.max(0,viewport?.offsetTop??0)}px`)
    root.dataset.compactViewport=String(height<500)
    const editing=document.activeElement?.matches('input,textarea,[contenteditable="true"]')??false
    root.dataset.keyboardOpen=String(editing&&(height<500||window.innerHeight-height>100))
  }
  const update=()=>{
   measure()
   cancelAnimationFrame(frame)
   frame=requestAnimationFrame(measure)
  }
  const onFocus=()=>{
   timers.splice(0).forEach(clearTimeout)
   update()
   // Keyboard animations can settle after focus, before the first input event.
   for(const delay of [50,250,500])timers.push(setTimeout(update,delay))
  }
  update();window.addEventListener('resize',update)
  viewport?.addEventListener('resize',update);viewport?.addEventListener('scroll',update)
  document.addEventListener('focusin',onFocus);document.addEventListener('focusout',onFocus)
  return()=>{timers.forEach(clearTimeout);cancelAnimationFrame(frame);window.removeEventListener('resize',update);viewport?.removeEventListener('resize',update);viewport?.removeEventListener('scroll',update);document.removeEventListener('focusin',onFocus);document.removeEventListener('focusout',onFocus);document.documentElement.style.removeProperty('--app-viewport-height');document.documentElement.style.removeProperty('--app-viewport-top');delete document.documentElement.dataset.compactViewport;delete document.documentElement.dataset.keyboardOpen}
 },[])
}
