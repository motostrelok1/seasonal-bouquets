import { createServer } from 'node:http';
import { getCatalog } from './db.js';
import { quote, ValidationError } from './quote.js';
import { createTestOrder, getTestOrder, getTestLocations, transitionTestOrder, OrderError } from './orders.js';

const MAX_BODY = 16 * 1024;
class HttpError extends Error {
  constructor(status,message) {super(message);this.status=status;}
}
function json(res,status,body,extra={}) {
  const data=JSON.stringify(body);
  res.writeHead(status,{'content-type':'application/json; charset=utf-8','content-length':Buffer.byteLength(data),'cache-control':'no-store','x-content-type-options':'nosniff',...extra});
  res.end(data);
}
async function parseBody(req) {
  const type=String(req.headers['content-type']??'').split(';',1)[0].trim().toLowerCase();
  if(type!=='application/json') {req.resume();throw new HttpError(415,'Ожидается application/json.');}
  const len=req.headers['content-length'];
  if(len!==undefined&&Number(len)>MAX_BODY) {req.resume();throw new HttpError(413,'Слишком большой запрос.');}
  const chunks=[];
  let size=0,tooLarge=false;
  for await (const chunk of req) {
    size+=chunk.length;
    if(size>MAX_BODY) tooLarge=true;
    if(!tooLarge) chunks.push(chunk);
  }
  if(tooLarge) throw new HttpError(413,'Слишком большой запрос.');
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));}
  catch {throw new HttpError(400,'Некорректный JSON.');}
}
const routes=new Map([['/api/health','GET'],['/api/catalog','GET'],['/api/quote','POST']]);

export function createApiServer(db,{ordersEnabled=false,storage='memory'}={}) {
  const server=createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},async (req,res)=>{
    try {
      const pathname=new URL(req.url,'http://127.0.0.1').pathname;
      const orderMatch=ordersEnabled?pathname.match(/^\/api\/test\/orders\/([^/]+)(\/transition)?$/):null;
      const collection=ordersEnabled&&pathname==='/api/test/orders';
      const locations=ordersEnabled&&pathname==='/api/test/locations';
      const method=routes.get(pathname)??(collection?'POST':locations?'GET':orderMatch?(orderMatch[2]?'POST':'GET'):null);
      if(!method){req.resume();return json(res,404,{error:'not_found',message:'Маршрут не найден.'});}
      if(req.method!==method){req.resume();return json(res,405,{error:'method_not_allowed',message:'Метод не поддерживается.'},{allow:method});}
      if(pathname==='/api/health'){
        const available=db.prepare('SELECT 1 AS ok').get().ok===1;
        return json(res,available?200:503,{status:available?'ok':'unavailable',demo:true,database:storage==='file'?'sqlite-file':'sqlite-memory'});
      }
      if(pathname==='/api/catalog') return json(res,200,getCatalog(db));
      if(locations) return json(res,200,{demo:true,locations:getTestLocations(db)});
      if(collection) {
        const result=createTestOrder(db,await parseBody(req),req.headers['idempotency-key']);
        return json(res,result.replay?200:201,result);
      }
      if(orderMatch) {
        const token=/^Bearer ([0-9a-f]{64})$/.exec(String(req.headers.authorization??''))?.[1];
        const order=orderMatch[2]?
          transitionTestOrder(db,orderMatch[1],token,await parseBody(req)):
          getTestOrder(db,orderMatch[1],token);
        return json(res,200,{order});
      }
      return json(res,200,quote(getCatalog(db),await parseBody(req)));
    } catch(e) {
      if(res.destroyed || res.writableEnded) return;
      if(e instanceof OrderError) return json(res,e.status,{error:e.code,message:e.message});
      const status=e instanceof ValidationError?400:e instanceof HttpError?e.status:500;
      if(status===500) return json(res,status,{error:'internal_error',message:'Внутренняя ошибка сервера.'});
      json(res,status,{error:status===400?'invalid_request':status===413?'body_too_large':'unsupported_media_type',message:e.message});
    }
  });
  server.maxHeadersCount=50;
  return server;
}

