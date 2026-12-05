// avfluma (validator, v5 pass, 2026-11-22): what AVFoundation shows, with content, not only a hash.
//   avfluma frames FILE      -> "duration <s>" then per decoded frame (AVAssetReader, edit list honoured):
//                               "<pts> <md5 of NV12 Y+CbCr rows (same as avf frames)> <mean luma Y 0-255>"
//   avfluma gen FILE t...    -> per requested time (AVAssetImageGenerator, zero tolerance):
//                               "<t> <actual> <md5 RGBA8 (same as avf gen)> <mean of R,G,B 0-255>"
// Same hashing as avf.swift so results compare with the harness's caches.
import AVFoundation
import CoreGraphics
import CryptoKit

func hex(_ d: some Digest) -> String { d.map { String(format: "%02x", $0) }.joined() }
let args = CommandLine.arguments
let mode = args[1]
let asset = AVURLAsset(url: URL(fileURLWithPath: args[2]), options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
let sem = DispatchSemaphore(value: 0)
var track: AVAssetTrack?
var dur = CMTime.zero
Task { track = try? await asset.loadTracks(withMediaType: .video).first; dur = (try? await asset.load(.duration)) ?? .invalid; sem.signal() }
sem.wait()
guard let track else { fputs("no video track\n", stderr); exit(2) }
if mode == "frames" {
  print("duration \(CMTimeGetSeconds(dur))")
  let reader = try! AVAssetReader(asset: asset)
  let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
  reader.add(out); reader.startReading()
  while let sb = out.copyNextSampleBuffer() {
    guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    var h = Insecure.MD5(); var ysum = 0; var yn = 0
    for plane in 0..<2 {
      let w = CVPixelBufferGetWidthOfPlane(pb, plane) * (plane == 0 ? 1 : 2)
      let base = CVPixelBufferGetBaseAddressOfPlane(pb, plane)!.assumingMemoryBound(to: UInt8.self)
      let stride = CVPixelBufferGetBytesPerRowOfPlane(pb, plane)
      for r in 0..<CVPixelBufferGetHeightOfPlane(pb, plane) {
        h.update(bufferPointer: UnsafeRawBufferPointer(start: base + r * stride, count: w))
        if plane == 0 { for c in 0..<w { ysum += Int(base[r * stride + c]) }; yn += w }
      }
    }
    CVPixelBufferUnlockBaseAddress(pb, .readOnly)
    print(String(format: "%.6f", CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))), hex(h.finalize()), String(format: "%.2f", Double(ysum) / Double(max(yn, 1))))
  }
} else {
  let g = AVAssetImageGenerator(asset: asset)
  g.requestedTimeToleranceBefore = .zero; g.requestedTimeToleranceAfter = .zero; g.appliesPreferredTrackTransform = false
  for t in args[3...] {
    var actual = CMTime.zero
    do {
      let img = try g.copyCGImage(at: CMTime(seconds: Double(t)!, preferredTimescale: 90000), actualTime: &actual)
      let w = img.width, hgt = img.height
      var buf = [UInt8](repeating: 0, count: w * hgt * 4)
      let ctx = CGContext(data: &buf, width: w, height: hgt, bitsPerComponent: 8, bytesPerRow: w * 4,
                          space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
      ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: hgt))
      var s = 0; for i in stride(from: 0, to: buf.count, by: 4) { s += Int(buf[i]) + Int(buf[i + 1]) + Int(buf[i + 2]) }
      print(t, String(format: "%.6f", CMTimeGetSeconds(actual)), hex(Insecure.MD5.hash(data: buf)), String(format: "%.2f", Double(s) / Double(w * hgt * 3)))
    } catch { print(t, "error", error.localizedDescription) }
  }
}
