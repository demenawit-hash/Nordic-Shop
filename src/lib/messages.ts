/** Customer-facing copy shared by server and client. Never expose internal reasons directly. */

export const PHOTO_REJECTION_COPY: Record<string, string> = {
  no_pet: "We couldn't find a pet in this photo. Please upload a photo where your pet is clearly visible.",
  multiple_pets: "We can see more than one animal. Please upload a photo with just one pet for now.",
  too_small: "Your pet looks a bit small in this photo. Try a closer photo where their face fills more of the picture.",
  blurry: "This photo looks a little blurry or dark. Please upload a sharper photo in good light.",
  face_not_visible: "We need to see your pet's face. Please upload a photo where they look towards the camera.",
  inappropriate: "We can't use this photo. Please upload a photo of your pet.",
  unreadable: "We couldn't read this photo. Please try a different one.",
};

export const DEFAULT_PHOTO_REJECTION = "Please upload a clearer photo where your pet is clearly visible.";

export type PublicArtworkStage = "queued" | "generating" | "evaluating" | "finalizing" | "ready" | "needs_review" | "failed";

export const STAGES: { key: PublicArtworkStage; label: string }[] = [
  { key: "queued", label: "Photo received" },
  { key: "generating", label: "Painting your portrait" },
  { key: "evaluating", label: "Checking every detail" },
  { key: "finalizing", label: "Preparing your print" },
];
