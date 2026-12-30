// Durable Object SQLite to the small D1 interface used by existing CatKeu code.
// All SQL is static server code. Never accept SQL or table names from a client.
export function createSqlAdapter(storage){
 const brand=Symbol('private statement');
 const execute=(sql,args)=>{
  const cursor=storage.sql.exec(sql,...args),results=cursor.toArray();
  const write=/^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);
  const changes=write?Number(storage.sql.exec('SELECT changes() AS n').one().n):0;
  return {results,meta:{changes},success:true};
 };
 function statement(sql,args=[]){
  const sync=()=>execute(sql,args);
  return {[brand]:sync,bind:(...values)=>statement(sql,values),first:async(column)=>{const row=sync().results[0]??null;return column&&row?row[column]:row},all:async()=>sync(),run:async()=>sync()};
 }
 return {prepare:statement,async batch(queries){
  return storage.transactionSync(()=>queries.map(q=>{if(!q?.[brand])throw Error('Invalid statement');return q[brand]()}));
 }};
}
