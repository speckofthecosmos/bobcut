// Independent AVFoundation probe for the validation harness.
//   avf frames FILE           -> "duration <s>" then one line per decoded frame: "<pts seconds> <md5 of NV12 Y+CbCr rows>"
//                                (AVAssetReader on the asset timeline, edit list honoured)
//   avf gen FILE t1 [t2 ...]  -> per requested time: "<t> <actual time> <md5 of RGBA8 render>" from
//                                AVAssetImageGenerator with zero tolerance before/after (what a player shows at t)
import AVFoundation
import CoreGraphics
import CryptoKit
import ImageIO
import UniformTypeIdentifiers

func hex(_ d: some Digest) -> String { d.map { String(format: "%02x", $0) }.joined() }
let args = CommandLine.arguments
let mode = args[1]
let asset = AVURLAsset(url: URL(fileURLWithPath: args[2]), options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
let sem = DispatchSemaphore(value: 0)
var track: AVAssetTrack?
var dur = CMTime.zero
Task {
  track = try? await asset.loadTracks(withMediaType: .video).first
  dur = (try? await asset.load(.duration)) ?? .invalid
  sem.signal()
}
sem.wait()
guard let track else { fputs("no video track\n", stderr); exit(2) }

if mode == "frames" {
  print("duration \(CMTimeGetSeconds(dur))")
  let reader = try! AVAssetReader(asset: asset)
  let out = AVAssetReaderTrackOutput(track: track, outputSettings: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
  reader.add(out)
  reader.startReading()
  while let sb = out.copyNextSampleBuffer() {
    guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    var h = Insecure.MD5()
    for plane in 0..<2 {
      let w = CVPixelBufferGetWidthOfPlane(pb, plane) * (plane == 0 ? 1 : 2)
      let base = CVPixelBufferGetBaseAddressOfPlane(pb, plane)!.assumingMemoryBound(to: UInt8.self)
      let stride = CVPixelBufferGetBytesPerRowOfPlane(pb, plane)
      for r in 0..<CVPixelBufferGetHeightOfPlane(pb, plane) {
        h.update(bufferPointer: UnsafeRawBufferPointer(start: base + r * stride, count: w))
      }
    }
    CVPixelBufferUnlockBaseAddress(pb, .readOnly)
    let pts = CMSampleBufferGetPresentationTimeStamp(sb)
    print(String(format: "%.6f", CMTimeGetSeconds(pts)), hex(h.finalize()))
  }
  if reader.status == .failed { fputs("reader failed: \(String(describing: reader.error))\n", stderr); exit(1) }
} else if mode == "gen" {
  let g = AVAssetImageGenerator(asset: asset)
  g.requestedTimeToleranceBefore = .zero
  g.requestedTimeToleranceAfter = .zero
  g.appliesPreferredTrackTransform = false
  for t in args[3...] {
    let req = CMTime(seconds: Double(t)!, preferredTimescale: 90000)
    var actual = CMTime.zero
    do {
      let img = try g.copyCGImage(at: req, actualTime: &actual)
      let w = img.width, hgt = img.height
      var buf = [UInt8](repeating: 0, count: w * hgt * 4)
      let ctx = CGContext(data: &buf, width: w, height: hgt, bitsPerComponent: 8, bytesPerRow: w * 4,
                          space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
      ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: hgt))
      print(t, String(format: "%.6f", CMTimeGetSeconds(actual)), hex(Insecure.MD5.hash(data: buf)), w, hgt)
      if let dir = ProcessInfo.processInfo.environment["AVF_PNG_DIR"],
         let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: "\(dir)/\(t).png") as CFURL, UTType.png.identifier as CFString, 1, nil) {
        CGImageDestinationAddImage(dst, img, nil); CGImageDestinationFinalize(dst)
      }
    } catch {
      print(t, "error", error.localizedDescription)
    }
  }
}
