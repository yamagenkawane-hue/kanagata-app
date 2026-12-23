"use client";

import {useEffect,useState} from "react";
import {firstStart} from "@/domain/start-limit";

// Refresh at the next half-hour boundary, including after PC sleep.
export function useStartMinimum(step=1_800_000){
  const [minimum,setMinimum]=useState(()=>firstStart(Date.now(),step));
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>;
    function refresh(){
      clearTimeout(timer);
      const now=Date.now();
      setMinimum(firstStart(now,step));
      timer=setTimeout(refresh,Math.ceil(now/step)*step-now+10);
    }
    refresh();
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[step]);
  return minimum;
}
