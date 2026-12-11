import {mediaReadFailure} from './media-read-diagnostics';
import { ArgumentsHost, BadRequestException, CallHandler, Catch, ExceptionFilter, ExecutionContext, HttpException, Injectable, NestInterceptor } from '@nestjs/common';
import {PlatformOperationsService} from './operations.service';
import {reject} from './http-error';
export {reject} from './http-error';
import { map } from 'rxjs/operators';
export const ok = <T>(data:T) => ({success:true,data,errorMessage:null,errorCode:null});
export const fail = (message:string,code:string) => ({success:false,data:null,errorMessage:message,errorCode:code});
@Injectable()
export class EnvelopeInterceptor implements NestInterceptor {
  intercept(_context:ExecutionContext,next:CallHandler){return next.handle().pipe(map(data=>ok(data??{})));}
}
export function isAbortedUpload(error:any,req:any){
 const path=String(req.route?.path||req.path||'').replace(/\/$/,'');
 return req.method==='POST'&&['/api/v1/media','/api/v1/media/guest'].includes(path)&&req.aborted===true&&req.complete===false&&
  (error?.message==='Request aborted'||error?.message==='Request closed'||error?.code==='ECONNRESET');
}
@Catch()
export class PlatformExceptionFilter implements ExceptionFilter {
  constructor(private operations?:PlatformOperationsService){}
  catch(error:any,host:ArgumentsHost){
    const req=host.switchToHttp().getRequest(),res=host.switchToHttp().getResponse();
    if(isAbortedUpload(error,req)){if(!res.destroyed&&!res.writableEnded&&!res.headersSent)res.status(499).json(fail('업로드 연결이 끊겼어요. 파일을 다시 올려 주세요.','UPLOAD_INTERRUPTED'));return;}
    const status=error instanceof HttpException?error.getStatus():error?.code==='P2002'?409:error?.code==='P2025'?404:Number.isInteger(error?.status)&&error.status>=400&&error.status<500?error.status:500;
    if(status>=500){void this.operations?.error('http.error',error,{status,method:req.method,route:req.route?.path||'unmatched',...req[mediaReadFailure]});}
    const payload:any=error instanceof HttpException?error.getResponse():{};
    // 2026-12-11 보안점검: Nest 가 body-parser SyntaxError·URIError 를 원문 문구 그대로 BadRequestException 으로 바꾼다. 플랫폼 코드는 reject()(code 포함)만 쓰므로 code 없는 BadRequestException 은 일반 문구로 돌려준다.
    if(error instanceof BadRequestException&&!payload.code){res.status(400).json(fail('요청 형식이 올바르지 않습니다.','INVALID_INPUT'));return;}
    const message=status===500?'서버 내부 오류가 발생했습니다.':typeof payload==='string'?payload:Array.isArray(payload.message)?payload.message.join(' '):payload.message||'요청을 처리하지 못했습니다.';
    res.status(status).json(fail(message,payload.code||({400:'INVALID_INPUT',401:'UNAUTHORIZED',403:'FORBIDDEN',404:'NOT_FOUND',409:'CONFLICT',413:'FILE_TOO_LARGE',429:'RATE_LIMITED',503:'PROVIDER_NOT_CONFIGURED'}[status]||'INTERNAL_ERROR')));
  }
}
export function text(value:unknown,max=2000,required=true){if(typeof value!=='string'||value.length>max||(required&&!value.trim()))reject(400,'INVALID_INPUT','입력값을 확인해주세요.');return value.trim();}
export const dateOnly=(date:Date)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
