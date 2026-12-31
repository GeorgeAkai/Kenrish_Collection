#!/bin/bash
# Deploy a kenrish image to Cloud Run. Prompts for the image tag (sha-...).

read -r -p "Enter the latest image tag (e.g. sha-f7364ef): " TAG
TAG="${TAG// /}"

if [[ ! "$TAG" =~ ^sha-[0-9a-f]{7,40}$ ]]; then
  echo "Invalid tag '$TAG' - expected format: sha-<hex commit id>" >&2
  exit 1
fi

IMAGE="docker.io/georgeakai/kenrish:${TAG}"
read -r -p "Deploy ${IMAGE} to kenrish-collection? [y/N] " CONFIRM
[[ "$CONFIRM" =~ ^[Yy]$ ]] || { echo "Aborted."; exit 1; }

gcloud run deploy kenrish-collection \
  --image="$IMAGE" \
  --region=us-central1 \
  --project=main-beanbag-500301-t2
