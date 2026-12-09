import { createServer, type ServerResponse } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import type { IngredientCatalog } from '../../src/domain/catalog.ts';
import { queryText } from '../../src/server/query-parser.ts';
import { ApiError } from '../../src/lib/errors.ts';
import { mockParse } from './parser.ts';
export type MockMode='normal'|'unavailable'|'timeout'|'invalid-response';
export const MODEL_VERSION='mock-query-v2';
export function createMockModel(catalog:IngredientCatalog,options:{mode?:MockMode;delayMs?:number}={}) {
  const mode=options.mode??'normal';
  const send=(res:ServerResponse,status:number,body:unknown)=>{
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','X-Catalog-Version':catalog.version,'X-Model-Version':MODEL_VERSION});
    res.end(JSON.stringify(body));
  };
  const server=createServer(async(req,res)=>{
    const requestId=String(req.headers['x-request-id']??randomUUID());
    try {
      if(req.method==='GET' && req.url==='/health/ready') {
        return send(res,mode==='unavailable'?503:200,{status:mode==='unavailable'?'unavailable':'ready',catalog_version:catalog.version,model_version:MODEL_VERSION});
      }
      if(req.method!=='POST' || req.url!=='/v1/parse-query') return send(res,404,{error:{code:'NOT_FOUND',message:'Маршрут не найден.'}});
      if(mode==='unavailable') throw new ApiError(503,'MODEL_UNAVAILABLE','Mock: сервис недоступен.');
      const chunks:Buffer[]=[];let size=0;
      for await(const chunk of req) {
        size+=chunk.length;
        if(size>16384) throw new ApiError(413,'BODY_TOO_LARGE','Слишком длинный запрос.');
        chunks.push(Buffer.from(chunk));
      }
      let body:unknown;
      try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
      catch{throw new ApiError(400,'INVALID_JSON','Некорректный JSON.');}
      const text=queryText(body);
      if(req.headers['x-catalog-version'] && req.headers['x-catalog-version']!==catalog.version)
        throw new ApiError(409,'CATALOG_VERSION_MISMATCH','Другой словарь.');
      if(mode==='timeout') {
        const abort=new AbortController();res.once('close',()=>abort.abort());
        try{await delay(options.delayMs??12000,undefined,{signal:abort.signal});}catch{return;}
        throw new ApiError(504,'MODEL_TIMEOUT','Mock: таймаут.');
      }
      return send(res,200,mode==='invalid-response'?{include:'не массив',exclude:[]}:mockParse(text,catalog));
    } catch(error) {
      const known=error instanceof ApiError?error:new ApiError(500,'INTERNAL_ERROR','Ошибка mock-сервиса.');
      send(res,known.status,known.body(requestId));
    }
  });
  server.requestTimeout=15000;server.headersTimeout=10000;
  return server;
}

