#!/usr/bin/env python3
"""
여행 대시보드 장소 대표사진 일괄 경량 WebP 변환기

사용법:
  python3 scripts/pack_photos.py <원본폴더> <tripId> [--width 600] [--quality 78]

예시:
  python3 scripts/pack_photos.py ~/Downloads/osaka-photos osaka2027

동작:
  - 지원 형식: .jpg, .jpeg, .png, .webp, .heic, .heif
  - 출력 경로: assets/photos/<tripId>/<파일명>.webp
  - 가로 최대 600px 리사이즈(원본이 작으면 유지), 품질 78, EXIF/GPS 메타데이터 완전 제거(-metadata none)
  - 변환 후 JSON에 바로 붙여넣을 상대 경로 목록 출력
"""

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SUPPORTED = {'.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif'}


def find_bin(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    for prefix in ('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'):
        cand = Path(prefix) / name
        if cand.exists():
            return str(cand)
    return ''


def slugify(stem: str) -> str:
    s = stem.strip().lower()
    s = re.sub(r'[\s/]+', '-', s)
    s = re.sub(r'[^0-9a-zA-Z가-힣_-]+', '', s)
    return s or 'photo'


def image_width(path: Path, sips_bin: str) -> int:
    if not sips_bin:
        return 0
    out = subprocess.run([sips_bin, '-g', 'pixelWidth', str(path)], capture_output=True, text=True)
    m = re.search(r'pixelWidth:\s*(\d+)', out.stdout)
    return int(m.group(1)) if m else 0


def main():
    ap = argparse.ArgumentParser(description='여행 장소 사진 일괄 WebP 변환기')
    ap.add_argument('src_dir', help='원본 이미지가 들어 있는 폴더 경로')
    ap.add_argument('trip_id', help='여행 ID (예: vietnam2026, osaka2027)')
    ap.add_argument('--width', type=int, default=600, help='최대 가로 픽셀 (기본 600)')
    ap.add_argument('--quality', type=int, default=78, help='WebP 품질 0~100 (기본 78)')
    args = ap.parse_args()

    cwebp_bin = find_bin('cwebp')
    sips_bin = find_bin('sips')
    if not cwebp_bin:
        print('오류: cwebp가 설치되어 있지 않습니다. (brew install webp)', file=sys.stderr)
        sys.exit(1)

    src_dir = Path(args.src_dir).expanduser().resolve()
    if not src_dir.is_dir():
        print(f'오류: 원본 폴더를 찾을 수 없습니다: {src_dir}', file=sys.stderr)
        sys.exit(1)

    repo_root = Path(__file__).resolve().parent.parent
    out_dir = repo_root / 'assets' / 'photos' / args.trip_id
    out_dir.mkdir(parents=True, exist_ok=True)

    files = sorted(p for p in src_dir.iterdir() if p.is_file() and p.suffix.lower() in SUPPORTED)
    if not files:
        print(f'변환할 이미지가 없습니다: {src_dir}')
        return

    converted = []
    total_in = 0
    total_out = 0

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        for src in files:
            work_src = src
            if src.suffix.lower() in ('.heic', '.heif'):
                if not sips_bin:
                    print(f'건너뜀(HEIC 변환 불가): {src.name}')
                    continue
                work_src = tmp_dir / (src.stem + '.png')
                subprocess.run([sips_bin, '-s', 'format', 'png', str(src), '--out', str(work_src)], check=True, capture_output=True)

            out_name = slugify(src.stem) + '.webp'
            out_path = out_dir / out_name
            w = image_width(work_src, sips_bin)

            cmd = [cwebp_bin, '-quiet', '-q', str(args.quality), '-metadata', 'none']
            if w == 0 or w > args.width:
                cmd += ['-resize', str(args.width), '0']
            cmd += [str(work_src), '-o', str(out_path)]
            subprocess.run(cmd, check=True)

            in_sz = src.stat().st_size
            out_sz = out_path.stat().st_size
            total_in += in_sz
            total_out += out_sz
            rel = f'./assets/photos/{args.trip_id}/{out_name}'
            converted.append((src.name, rel, in_sz, out_sz))

    print(f'변환 완료: {len(converted)}장 → {out_dir}')
    print(f'총 용량: {total_in/1024:.1f} KB → {total_out/1024:.1f} KB ({(1 - total_out/max(total_in,1))*100:.0f}% 절감)\n')
    for orig, rel, isz, osz in converted:
        print(f'  {orig} → "{rel}" ({osz/1024:.1f} KB)')


if __name__ == '__main__':
    main()
