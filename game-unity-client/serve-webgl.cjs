const http=require('http'), fs=require('fs'), path=require('path');
const base=path.join(__dirname,'Builds/WebGL');
const srv=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 let file=path.resolve(base,'.'+(url.pathname==='/'?'/index.html':url.pathname));
 if(!file.startsWith(base+path.sep)){res.statusCode=403;return res.end()}
 if(file.endsWith('.bundle')&&fs.existsSync(file+'.gz')) file+='.gz';
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end()}
 if(file.endsWith('.gz'))res.setHeader('Content-Encoding','gzip');
 if(file.endsWith('.br'))res.setHeader('Content-Encoding','br');
 res.setHeader('Content-Type',({wasm:'application/wasm',js:'application/javascript',html:'text/html',css:'text/css',png:'image/png',ico:'image/x-icon'})[file.replace(/\.(gz|br)$/,'').split('.').pop()]||'application/octet-stream');
 res.setHeader('Content-Length',fs.statSync(file).size);
 fs.createReadStream(file).pipe(res);
});
module.exports={srv,base};
if(require.main===module) srv.listen(Number(process.argv[2]||8090),'127.0.0.1',()=>console.log('http://127.0.0.1:'+srv.address().port+'/'));
