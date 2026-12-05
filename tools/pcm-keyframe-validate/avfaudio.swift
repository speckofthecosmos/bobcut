// Validator's own AVFoundation audio probe (pass 3, 2026-11-22; independent of the tool author's avf-av.swift).
//   avfaudio FILE OUT.f32 [TRACK]  -> prints JSON {rate, channels, first_pts, frames, video_first_pts}; writes the audio track's
//   decoded samples (AVAssetReader on the asset timeline, edit lists honoured, Float32 interleaved) to OUT.f32.
import AVFoundation
let args = CommandLine.arguments
let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]), options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
let sem = DispatchSemaphore(value: 0)
var atrack: AVAssetTrack?; var vtrack: AVAssetTrack?
// optional 3rd argument (2026-11-22, v5 pass): audio track index among the asset's audio tracks (default 0)
let tix = args.count > 3 ? Int(args[3])! : 0
Task { let at = (try? await asset.loadTracks(withMediaType: .audio)) ?? []; atrack = tix < at.count ? at[tix] : nil; vtrack = try? await asset.loadTracks(withMediaType: .video).first; sem.signal() }
sem.wait()
guard let atrack else { print("{\"error\":\"no audio track\"}"); exit(2) }
let reader = try! AVAssetReader(asset: asset)
let out = AVAssetReaderTrackOutput(track: atrack, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 32,
  AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false])
reader.add(out)
var vfirst: Double? = nil
if let vtrack {
  let r2 = try! AVAssetReader(asset: asset)
  let o2 = AVAssetReaderTrackOutput(track: vtrack, outputSettings: nil); r2.add(o2); r2.startReading()
  var best = Double.infinity
  while let sb = o2.copyNextSampleBuffer() { if CMSampleBufferGetNumSamples(sb) > 0 { best = min(best, CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))) } }
  vfirst = best.isFinite ? best : nil
}
reader.startReading()
FileManager.default.createFile(atPath: args[2], contents: nil)
let fh = FileHandle(forWritingAtPath: args[2])!
var first: Double? = nil; var frames = 0; var rate = 0.0; var ch = 0
while let sb = out.copyNextSampleBuffer() {
  if first == nil { first = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb)) }
  if let fd = CMSampleBufferGetFormatDescription(sb), let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(fd)?.pointee { rate = asbd.mSampleRate; ch = Int(asbd.mChannelsPerFrame) }
  frames += CMSampleBufferGetNumSamples(sb)
  if let bb = CMSampleBufferGetDataBuffer(sb) {
    var len = 0; var ptr: UnsafeMutablePointer<Int8>?
    CMBlockBufferGetDataPointer(bb, atOffset: 0, lengthAtOffsetOut: nil, totalLengthOut: &len, dataPointerOut: &ptr)
    var data = Data(count: len); _ = data.withUnsafeMutableBytes { CMBlockBufferCopyDataBytes(bb, atOffset: 0, dataLength: len, destination: $0.baseAddress!) }
    fh.write(data)
  }
}
fh.closeFile()
if reader.status == .failed { fputs("reader failed: \(String(describing: reader.error))\n", stderr) }
print("{\"rate\":\(rate),\"channels\":\(ch),\"first_pts\":\(first ?? -1),\"frames\":\(frames),\"video_first_pts\":\(vfirst ?? -1)}")
