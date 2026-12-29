// Sweep one second of reveal phases at 1 ms intervals. No inference or network.
const interval = 1000
const waits = Array.from({length:interval},(_,phase)=> (interval-phase)%interval).sort((a,b)=>a-b)
for(const duration of [100,250,500,1000,2000]){
 const visible=waits.filter(wait=>wait<duration).length
 console.log({durationMs:duration,seenPercent:visible/10})
}
console.log({meanMs:waits.reduce((a,b)=>a+b)/interval,p95Ms:waits[Math.ceil(interval*.95)-1]})
