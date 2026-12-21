# TorrServer MatriX.152 -gst build: HLS with copied video and AAC audio for browsers without Dolby/DTS decoders.
# Same flags and /opt/ts layout as ghcr.io/yourok/torrserver, so the existing volume keeps its torrents and settings.
# ffmpeg provides the ffprobe that /ffp (track probing) runs, as the upstream image does.
FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    gstreamer1.0-tools gstreamer1.0-plugins-base gstreamer1.0-plugins-base-apps gstreamer1.0-plugins-good \
    gstreamer1.0-plugins-bad gstreamer1.0-plugins-ugly gstreamer1.0-libav ffmpeg \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /usr/local/bin/torrserver https://github.com/YouROK/TorrServer/releases/download/MatriX.152/TorrServer-gst-linux-arm64 \
  && echo "043a27cb8031d600307a536eb8bdb684ba139b05f3c3b0218fcc58798d1c8af2  /usr/local/bin/torrserver" | sha256sum -c - \
  && chmod +x /usr/local/bin/torrserver
ENV GODEBUG=madvdontneed=1
CMD ["torrserver", "--path", "/opt/ts/config", "--logpath", "/opt/ts/log", "--port", "8090", "--torrentsdir", "/opt/ts/torrents"]
