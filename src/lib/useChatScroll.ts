import { useCallback,useEffect,useLayoutEffect, useRef, type KeyboardEvent, type UIEvent, type WheelEvent,type TouchEvent } from 'react'

export function useChatScroll(chatId: string | null, content: unknown, tool: unknown) { // Följer nya chattsvar tills användaren scrollar
  const ref = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const previousTop = useRef(0)
  const gestureUntil=useRef(0)
  const touch=useRef<{x:number;y:number}|null>(null)
  const followBottom=useCallback(()=>{
    const scroller=ref.current
    if(!scroller||!following.current)return
    scroller.scrollTop=scroller.scrollHeight
    scroller.scrollLeft=0
    previousTop.current=scroller.scrollTop
  },[])
  useLayoutEffect(() => {
    following.current = true
    previousTop.current = 0
    gestureUntil.current=0
  }, [chatId])
  useLayoutEffect(() => {
    followBottom()
  }, [chatId, content, tool,followBottom])
  useEffect(()=>{
    const scroller = ref.current
    if(!scroller)return
    let active=true
    const follow=()=>{if(active)followBottom()}
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(follow)
    observer?.observe(scroller)
    if(scroller.firstElementChild)observer?.observe(scroller.firstElementChild)
    void document.fonts?.ready.then(follow)
    return()=>{active=false;observer?.disconnect()}
  },[chatId,followBottom])
  return {
    ref,
    onWheel: (event: WheelEvent<HTMLDivElement>) => { if (event.deltaY < 0) following.current = false },
    onPointerDown:()=>{gestureUntil.current=Date.now()+1000},
    onPointerMove:(event:import('react').PointerEvent<HTMLDivElement>)=>{if(event.buttons)gestureUntil.current=Date.now()+1000},
    onTouchStart:(event:TouchEvent<HTMLDivElement>)=>{const point=event.touches[0];touch.current=point?{x:point.clientX,y:point.clientY}:null},
    onTouchMove:(event:TouchEvent<HTMLDivElement>)=>{
      const point=event.touches[0],start=touch.current
      if(point&&start&&point.clientY-start.y>3&&Math.abs(point.clientY-start.y)>Math.abs(point.clientX-start.x))following.current=false
    },
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) following.current = false
    },
    onScroll: (event: UIEvent<HTMLDivElement>) => {
      const scroller = event.currentTarget
      if(scroller.scrollLeft!==0)scroller.scrollLeft=0
      if (scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 32) following.current = true
      else if (gestureUntil.current>Date.now() && scroller.scrollTop < previousTop.current - 1) following.current = false
      previousTop.current = scroller.scrollTop
    },
  }
}
