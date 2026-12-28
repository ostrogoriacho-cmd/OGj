import {carryShift,eligible,type Operator,type PlanSite} from './plan.ts';

type Account = Operator & {assignedJournals?:number[]};
export function canManageShift(site:PlanSite,u?:Account){
  return eligible(site,u)&&!!u&&(u.role==='admin'||!u.assignedJournals||
    u.assignedJournals.some(j=>site.enabled.includes(j)));
}

// Revocation releases a shift in the same commit as the rights change.
// Keep its owner in history and require a new manual start even if access returns.
export function reconcileShift<T extends PlanSite>(point:T,users:Account[],now:Date):T{
  const owner=point.shift;
  if(!owner)return point;
  const person=users.find(u=>u.id===owner.user);
  if(owner.released)return point;
  if(!canManageShift(point,person)){
    return {...point,shift:{...owner,ended:owner.ended||now.toISOString(),released:true}};
  }
  const next=carryShift(point,users,now);
  if(next===point&&!owner.ended&&person&&person.fullName!==owner.name)
    return {...point,shift:{...owner,name:person.fullName}};
  return next;
}

// Both surfaces use the scheduled minute at the point, including overnight shifts.
export const reminderStage=(elapsed:number)=>elapsed<0?0:elapsed<30?1:2;
