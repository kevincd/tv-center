# Controlled BEP9 peer and tracker; run only against a disposable TorrServer on port 18090.
# Asserts metadata-only inspection, then proves the peer can serve content on explicit play.
import socket,struct,hashlib,threading,time,json,urllib.request,urllib.parse,http.server

def enc(x):
 if isinstance(x,int):return b'i'+str(x).encode()+b'e'
 if isinstance(x,str):x=x.encode()
 if isinstance(x,bytes):return str(len(x)).encode()+b':'+x
 if isinstance(x,list):return b'l'+b''.join(map(enc,x))+b'e'
 return b'd'+b''.join(enc(k)+enc(v) for k,v in sorted(x.items()))+b'e'
def dec(b,p=0):
 if b[p:p+1]==b'i':
  e=b.index(b'e',p);return int(b[p+1:e]),e+1
 if b[p:p+1] in (b'd',b'l'):
  d={} if b[p:p+1]==b'd' else [];p+=1
  while b[p:p+1]!=b'e':
   a,p=dec(b,p)
   if isinstance(d,dict):v,p=dec(b,p);d[a]=v
   else:d.append(a)
  return d,p+1
 e=b.index(b':',p);n=int(b[p:e]);return b[e+1:e+1+n],e+1+n
payload=b'controlled legal test fixture v2\n'*2400
pl=16384
info=enc({b'length':len(payload),b'name':b'Fixture.Castellano.mp4',b'piece length':pl,b'pieces':b''.join(hashlib.sha1(payload[i:i+pl]).digest() for i in range(0,len(payload),pl)),b'private':1})
ih=hashlib.sha1(info).digest()
counters={'metadata_requests':0,'piece_requests':0,'content_bytes_sent':0,'connections':0}
def exact(c,n):
 b=b''
 while len(b)<n:
  d=c.recv(n-len(b))
  if not d:raise EOFError()
  b+=d
 return b

def peer(c, outgoing=False):
 counters['connections']+=1
 try:
  c.settimeout(5)
  hs=bytes([19])+b'BitTorrent protocol'+bytes([0,0,0,0,0,16,0,0])+ih+b'-TEST00-123456789012'
  if outgoing:c.sendall(hs)
  h=exact(c,68)
  if not outgoing:c.sendall(hs)
  c.settimeout(35)
  def send(b):c.sendall(struct.pack('!I',len(b))+b)
  send(b'\x14\x00'+enc({b'm':{b'ut_metadata':1},b'metadata_size':len(info)}))
  send(b'\x05'+bytes([0xff >> (8-((len(payload)+pl-1)//pl)) << (8-((len(payload)+pl-1)//pl))]));send(b'\x01')
  ext=1
  while True:
   n=struct.unpack('!I',exact(c,4))[0]
   if not n:continue
   b=exact(c,n)
   if b[:2]==b'\x14\x00':ext=dec(b[2:])[0].get(b'm',{}).get(b'ut_metadata',1)
   elif b[:2]==b'\x14\x01':
    v,_=dec(b[2:])
    if v.get(b'msg_type')==0:
     counters['metadata_requests']+=1
     send(bytes([20,ext])+enc({b'msg_type':1,b'piece':v[b'piece'],b'total_size':len(info)})+info)
   elif b[0]==6:
    piece,begin,length=struct.unpack('!III',b[1:]);data=payload[piece*pl+begin:piece*pl+begin+length]
    counters['piece_requests']+=1;counters['content_bytes_sent']+=len(data)
    send(b'\x07'+struct.pack('!II',piece,begin)+data)
 except (EOFError,OSError):pass
 finally:c.close()
def accept():
 s=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',18092));s.listen()
 while True:threading.Thread(target=peer,args=(s.accept()[0],),daemon=True).start()
class Tracker(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  b=enc({b'interval':10,b'complete':1,b'incomplete':0,b'peers':socket.inet_aton('127.0.0.1')+struct.pack('!H',18092)})
  self.send_response(200);self.end_headers();self.wfile.write(b)
 def log_message(self,*a):pass
threading.Thread(target=accept,daemon=True).start()
threading.Thread(target=http.server.HTTPServer(('127.0.0.1',18091),Tracker).serve_forever,daemon=True).start()
magnet='magnet:?xt=urn:btih:'+ih.hex()+'&dn=Fixture&tr='+urllib.parse.quote('http://127.0.0.1:18091/announce',safe='')
url='http://127.0.0.1:18090/stream?link='+urllib.parse.quote(magnet,safe='')+'&stat'
def initiate():
 time.sleep(2)
 try:peer(socket.create_connection(('127.0.0.1',18093)),True)
 except OSError:pass
threading.Thread(target=initiate,daemon=True).start()
def stat():return json.load(urllib.request.urlopen(url,timeout=45))
try:
 first=stat();time.sleep(10);second=stat()
 result={'hash':ih.hex(),'magnet':magnet,'initial_stat':first,'after_10s_stat':second,'inspection_peer_counters':dict(counters)}
 print(json.dumps(result),flush=True)
 assert first['hash']==ih.hex() and first['file_stats']
 assert counters['metadata_requests']>0
 assert counters['piece_requests']==0 and counters['content_bytes_sent']==0
 # Positive control demonstrates that this peer can serve real content pieces.
 with urllib.request.urlopen('http://127.0.0.1:18090/stream?link='+ih.hex()+'&index=1&play',timeout=30) as r:r.read(100)
 print(json.dumps({'positive_control':dict(counters)}),flush=True)
 assert counters['piece_requests']>0 and counters['content_bytes_sent']>0
except Exception as e:
 print(json.dumps({'error':str(e),'peer_counters':counters}),flush=True);raise
