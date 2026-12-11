// Shared image/video viewer selection (BinaryViewer + PreviewPane).
// Bars stay with the caller; this only picks the viewer node.
import { h } from "vue";
import { ImagePreview } from "./ImagePreview";
import { VideoPlayer } from "./VideoPlayer";
import { isImagePath, isVideoPath } from "../media";

export function mediaViewerNode(path: string, keyPrefix = "") {
  if (isImagePath(path)) return h(ImagePreview, { path, key: `${keyPrefix  }img${  path}` });
  if (isVideoPath(path)) return h(VideoPlayer, { path, key: `${keyPrefix  }vid${  path}` });
  return null;
}
