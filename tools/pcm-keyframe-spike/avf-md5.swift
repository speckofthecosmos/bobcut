// Decode a movie's video track with AVFoundation (AVAssetReader, edit list honoured) and print one MD5
// per frame over the NV12 planes (Y rows then interleaved CbCr rows, no row padding), i.e. the same
// bytes ffmpeg's `-pix_fmt nv12 -f framemd5` hashes.  usage: swift avf-md5.swift file.mp4
import AVFoundation
import CryptoKit

let url = URL(fileURLWithPath: CommandLine.arguments[1])
let asset = AVURLAsset(url: url)
let sem = DispatchSemaphore(value: 0)
var track: AVAssetTrack?
Task { track = try? await asset.loadTracks(withMediaType: .video).first; sem.signal() }
sem.wait()
guard let track else { fputs("no video track\n", stderr); exit(2) }
let reader = try! AVAssetReader(asset: asset)
let out = AVAssetReaderTrackOutput(track: track, outputSettings: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
reader.add(out)
reader.startReading()
var n = 0
while let sb = out.copyNextSampleBuffer() {
    guard let pb = CMSampleBufferGetImageBuffer(sb) else { continue }
    CVPixelBufferLockBaseAddress(pb, .readOnly)
    var h = Insecure.MD5()
    let dump = ProcessInfo.processInfo.environment["AVF_DUMP"].flatMap { FileHandle(forWritingAtPath: $0) }
    if n == 0, let dump { fputs("fmt \(CVPixelBufferGetPixelFormatType(pb)) w \(CVPixelBufferGetWidth(pb)) h \(CVPixelBufferGetHeight(pb))\n", stderr); _ = dump }
    let w = CVPixelBufferGetWidthOfPlane(pb, 0)
    for plane in 0..<2 {
        let base = CVPixelBufferGetBaseAddressOfPlane(pb, plane)!.assumingMemoryBound(to: UInt8.self)
        let stride = CVPixelBufferGetBytesPerRowOfPlane(pb, plane)
        for r in 0..<CVPixelBufferGetHeightOfPlane(pb, plane) {
            let row = UnsafeRawBufferPointer(start: base + r * stride, count: w)
            h.update(bufferPointer: row)
            if n == 0, let dump { dump.write(Data(row)) }
        }
    }
    CVPixelBufferUnlockBaseAddress(pb, .readOnly)
    print(h.finalize().map { String(format: "%02x", $0) }.joined())
    n += 1
}
if reader.status == .failed { fputs("reader failed: \(String(describing: reader.error))\n", stderr); exit(1) }
fputs("frames: \(n)\n", stderr)
