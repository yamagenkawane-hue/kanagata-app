import { maintenanceBlocks, at, fromLocalInput, localInput, movePriority, overlaps, placeAtRequestedStart, processCatalog, SHIFT_END, SHIFT_START, type PlanData, type Segment, type Task } from "./planning.ts";
import { validDuration } from "./duration.ts";

function machineBookings(data:Pick<PlanData,"tasks"|"maintenance">, task:Task) {
 const machine = data.tasks.filter(item=>item.id!==task.id && item.equipmentId===task.equipmentId && Boolean(task.equipmentId));
 const busy = machine.flatMap(item=>(item.status==="completed"&&item.actualStart&&item.actualEnd
   ? [{start:item.actualStart,end:item.actualEnd}]
   : item.segments.length ? item.segments : [{start:item.plannedStart,end:item.plannedEnd}])
   .map(segment=>({...segment,partId:item.partId,taskId:item.id})));
 busy.push(...maintenanceBlocks(data,task.equipmentId));
 return {machine,busy};
}

// The scheduler respects queue order even when a later reservation leaves a gap.
// Give an ordinary booking the rank of the slot it can actually occupy.
export function placeInMachineGap(data:Pick<PlanData,"tasks"|"maintenance"|"calendar"|"processes">, task:Task, notBefore=task.earliestStart) {
 const {machine,busy} = machineBookings(data,task);
 const order = processCatalog(data).map(process=>process.code);
 const preceding = data.tasks.filter(item=>item.partId===task.partId &&
   order.indexOf(item.process)<order.indexOf(task.process));
 const start = Math.max(Date.parse(task.earliestStart),Date.parse(notBefore),
   ...preceding.map(item=>Date.parse(item.status==="completed" && item.actualEnd ? item.actualEnd : item.plannedEnd)));
 const placed = placeAtRequestedStart({...task,earliestStart:new Date(start).toISOString()},data.calendar,30,busy);
 const queue = machine.filter(item=>item.status==="pending").sort((a,b)=>a.priority-b.priority);
 const next = queue.findIndex(item=>Date.parse(item.plannedStart)>=Date.parse(placed.plannedEnd));
 const tasks = [...data.tasks];
 const index = tasks.findIndex(item=>item.id===task.id);
 tasks[index<0 ? tasks.length : index] = {...placed,earliestStart:task.earliestStart};
 return {tasks:movePriority(tasks,task.id,next<0 ? queue.length+1 : next+1),end:placed.plannedEnd};
}

export function availableStarts(day:string, task:Task, data:Pick<PlanData,"tasks"|"maintenance"|"calendar">):string[] {
 return startOptions(day,task,data.calendar,machineBookings(data,task).busy);
}

function startOptions(day:string,task:Task,calendar:PlanData["calendar"],busy:Segment[]) {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day) || !validDuration(task.process,task.duration))return [];
 const result:string[]=[];
 for(let minute=0;minute<1440;minute+=30){
  const start=at(day,minute);
  // Skip occupied starts before allocating the full required duration.
  if(busy.some(segment=>overlaps(segment,{start,end:at(day,minute+1)})))continue;
  try{
   const placed=placeAtRequestedStart({...task,earliestStart:start},calendar);
   if(placed.plannedStart===start && !placed.segments.some(segment=>busy.some(other=>overlaps(segment,other))))result.push(localInput(start));
  }catch{ /* Missing calendar or invalid duration has no selectable start. */ }
 }
 return result;
}

type Booking = Segment & {partId:string;taskId:string};
type Slot = Booking | (Segment & {starts:string[]});
type Schedule = Pick<PlanData,"tasks"|"maintenance"|"calendar">;

// Bookings can overlap each other or cross midnight. Keep each visible, but
// subtract their union when finding gaps. Display all timestamps in Japan time.
export function machineDay(day:string,task:Task,data:Schedule,minimum="") {
 const rows:Slot[]=[];
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return {rows,options:[]};
 const {busy}=machineBookings(data,task);
 const options=startOptions(day,task,data.calendar,busy).filter(time=>time>=minimum);
 const date={start:at(day,0),end:at(day,1440)};
 const until=Date.parse(task.overnight ? date.end : at(day,SHIFT_END));
 let cursor=Math.max(Date.parse(task.overnight ? date.start : at(day,SHIFT_START)),minimum?Date.parse(fromLocalInput(minimum)):-Infinity);
 function addGap(limit:number) {
   const end=Math.min(limit,until);
   if(cursor>=end || (!task.overnight&&!data.calendar[day]))return;
   const startIso=new Date(cursor).toISOString(),endIso=new Date(end).toISOString();
   const from=localInput(startIso),to=localInput(endIso);
   rows.push({start:startIso,end:endIso,starts:options.filter(value=>value>=from&&value<to)});
 }
 for(const item of busy.filter(b=>overlaps(b,date)).sort((a,b)=>Date.parse(a.start)-Date.parse(b.start))){
   addGap(Date.parse(item.start));
   rows.push(item);
   cursor=Math.max(cursor,Date.parse(item.end));
 }
 addGap(until);
 return {rows,options};
}

export function checkMachineStart(value:string,task:Task,data:Schedule) {
 const conflicts:(Booking & {overlap:Segment})[]=[];
 let next="";
 if(!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)||!validDuration(task.process,task.duration))return {conflicts,next};
 const start=fromLocalInput(value);
 const requested={...task,earliestStart:start};
 const {busy}=machineBookings(data,task);
 // Test the user's actual input before the scheduler can move it out of a collision.
 let segments=[{start,end:new Date(Date.parse(start)+task.duration*60000).toISOString()}];
 if(!["machining","grinding","wire"].includes(task.process)){
   try {segments=placeAtRequestedStart(requested,data.calendar).segments;}
   catch {return {conflicts,next};}
 }
 for(const booked of busy){
   for(const segment of segments){
     if(!overlaps(booked,segment))continue;
     conflicts.push({...booked,overlap:{
       start:new Date(Math.max(Date.parse(booked.start),Date.parse(segment.start))).toISOString(),
       end:new Date(Math.min(Date.parse(booked.end),Date.parse(segment.end))).toISOString(),
     }});
   }
 }
 conflicts.sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
 try {
   next=localInput(placeAtRequestedStart(requested,data.calendar,30,busy).plannedStart);
 } catch { /* Keep the conflict visible even when the calendar runs out. */ }
 return {conflicts,next};
}
