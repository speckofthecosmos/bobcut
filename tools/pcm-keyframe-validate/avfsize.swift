// avfsize FILE...: AVFoundation's display geometry (validator pass 3): track naturalSize, preferredTransform, asset
// preferredTransform, and the size of an AVAssetImageGenerator image with appliesPreferredTrackTransform = true.
import AVFoundation
for path in CommandLine.arguments.dropFirst() {
  let asset = AVURLAsset(url: URL(fileURLWithPath: path))
  let sem = DispatchSemaphore(value: 0)
  var line = path
  Task {
    if let t = try? await asset.loadTracks(withMediaType: .video).first {
      let ns = (try? await t.load(.naturalSize)) ?? .zero
      let tr = (try? await t.load(.preferredTransform)) ?? .identity
      let at = (try? await asset.load(.preferredTransform)) ?? .identity
      let g = AVAssetImageGenerator(asset: asset); g.appliesPreferredTrackTransform = true
      g.requestedTimeToleranceBefore = .zero; g.requestedTimeToleranceAfter = .positiveInfinity
      var isz = "?"
      if let r = try? await g.image(at: .zero) { isz = "\(r.image.width)x\(r.image.height)" }
      let disp = ns.applying(tr)
      line += " naturalSize=\(ns.width)x\(ns.height) trackTransform=[\(tr.a),\(tr.b),\(tr.c),\(tr.d)] assetTransform=[\(at.a),\(at.b),\(at.c),\(at.d)] naturalSize*trackTransform=\(abs(disp.width))x\(abs(disp.height)) generatorImage=\(isz)"
    }
    sem.signal()
  }
  sem.wait(); print(line)
}
