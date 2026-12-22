import { at, localInput, movePriority, overlaps, placeAtRequestedStart, processCatalog, type PlanData, type Task } from "./planning.ts";

function machineBookings(tasks:Task[], task:Task) {
 const machine = tasks.filter(item=>item.id!==task.id && item.equipmentId===task.equipmentId && Boolean(task.equipmentId));
 const busy = machine.flatMap(item=>item.status==="completed"&&item.actualStart&&item.actualEnd
   ? [{start:item.actualStart,end:item.actualEnd}]
   : item.segments.length ? item.segments : [{start:item.plannedStart,end:item.plannedEnd}]);
 return {machine,busy};
}

// The scheduler respects queue order even when a later reservation leaves a gap.
// Give an ordinary booking the rank of the slot it can actually occupy.
export function placeInMachineGap(data:Pick<PlanData,"tasks"|"calendar"|"processes">, task:Task, notBefore=task.earliestStart) {
 const {machine,busy} = machineBookings(data.tasks,task);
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

export function availableStarts(day:string, task:Task, data:Pick<PlanData,"tasks"|"calendar">):string[] {
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(task.duration) || task.duration<=0)return [];
 const {busy}=machineBookings(data.tasks,task);
 const result:string[]=[];
 for(let minute=0;minute<1440;minute+=30){
  const start=at(day,minute);
  // Skip occupied starts before allocating the full required duration.
  if(busy.some(segment=>overlaps(segment,{start,end:at(day,minute+1)})))continue;
  try{
   const placed=placeAtRequestedStart({...task,earliestStart:start},data.calendar);
   if(placed.plannedStart===start && !placed.segments.some(segment=>busy.some(other=>overlaps(segment,other))))result.push(localInput(start));
  }catch{ /* Missing calendar or invalid duration has no selectable start. */ }
 }
 return result;
}
