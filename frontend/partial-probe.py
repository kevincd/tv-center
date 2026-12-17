# Local experiment only: requires installed ffmpeg/ffprobe; does not contact production.
import json, subprocess, tempfile
from pathlib import Path


def run(args):
 return subprocess.run(args, check=True, capture_output=True, timeout=60)


def probe(path):
 result = subprocess.run(['ffprobe', '-v', 'error', '-probesize', '32768',
  '-analyzeduration', '0', '-show_entries',
  'stream=codec_type,codec_name:stream_tags=language,title', '-of', 'json', str(path)],
  capture_output=True, timeout=10)
 return json.loads(result.stdout or b'{}').get('streams', [])


with tempfile.TemporaryDirectory(prefix='tv-partial-media-') as directory:
 root = Path(directory)
 mkv = root / 'tracks.mkv'
 run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25',
  '-f', 'lavfi', '-i', 'sine=frequency=440', '-f', 'lavfi', '-i', 'sine=frequency=880',
  '-t', '90', '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'mpeg4', '-q:v', '2',
  '-c:a', 'aac', '-metadata:s:a:0', 'language=eng', '-metadata:s:a:1', 'language=spa',
  '-metadata:s:a:1', 'title=Castellano', str(mkv)])
 tail, fast = root / 'tail.mp4', root / 'fast.mp4'
 run(['ffmpeg', '-v', 'error', '-i', str(mkv), '-map', '0', '-c', 'copy', str(tail)])
 run(['ffmpeg', '-v', 'error', '-i', str(tail), '-map', '0', '-c', 'copy',
  '-movflags', '+faststart', str(fast)])
 rows = []
 for source, budget in [(mkv, 65536), (fast, 262144), (tail, 1048576)]:
  target = root / ('prefix-' + source.name)
  with source.open('rb') as stream: target.write_bytes(stream.read(budget))
  streams = probe(target)
  assert (not streams) if source == tail else any(s.get('tags', {}).get('language') == 'spa' for s in streams)
  rows.append(dict(file=source.name, file_bytes=source.stat().st_size, read_bytes=budget, streams=streams))
 # Preserve offsets with a sparse file: inspect head and tail without full download.
 sparse = root / 'sparse.mp4'
 with tail.open('rb') as stream, sparse.open('wb') as output:
  output.write(stream.read(65536))
  stream.seek(-262144, 2)
  output.seek(tail.stat().st_size - 262144)
  output.write(stream.read())
 streams = probe(sparse)
 assert any(s.get('tags', {}).get('language') == 'spa' for s in streams)
 rows.append(dict(file='tail.mp4 head+tail', read_bytes=327680, streams=streams))
 unknown = root / 'unknown.mkv'
 run(['ffmpeg', '-v', 'error', '-i', str(mkv), '-map', '0', '-c', 'copy',
  '-metadata:s:a:1', 'language=und', '-metadata:s:a:1', 'title=', str(unknown)])
 assert not any(s.get('tags', {}).get('language') == 'spa' for s in probe(unknown))
 srt = root / 'fixture.srt'
 srt.write_text('1\n00:00:00,000 --> 00:00:01,000\nControlled subtitle fixture\n')
 subtitled = root / 'subtitled.mkv'
 run(['ffmpeg', '-v', 'error', '-i', str(mkv), '-i', str(srt), '-map', '0', '-map', '1',
  '-c', 'copy', '-metadata:s:s:0', 'language=rus', str(subtitled)])
 with subtitled.open('rb') as stream: (root / 'sub-prefix.mkv').write_bytes(stream.read(65536))
 streams = probe(root / 'sub-prefix.mkv')
 assert any(s.get('codec_type') == 'subtitle' and s.get('tags', {}).get('language') == 'rus' for s in streams)
 rows.append(dict(file='subtitled.mkv', read_bytes=65536, streams=streams))
 print(json.dumps(rows, indent=2))
