#!/usr/bin/env bash
# Stands in for the BigWigs packager where it isn't available: same options, tracked files as they are on disk.
while getopts "dzr:" o; do case $o in r) out=$OPTARG ;; *) ;; esac; done
if [ ! -d .git ]; then echo "No Git, SVN, or Hg checkout found." >&2; exit 1; fi
name=$(sed -n 's/^package-as: *\([A-Za-z]*\).*/\1/p' .pkgmeta)
version=$(git describe --tags --always)
git ls-files | while read -r f; do
  case $f in tests/*|.*) continue ;; esac
  mkdir -p "$out/$name/$(dirname "$f")"
  sed "s/@project-version@/$version/" "$f" > "$out/$name/$f"
done
if [ -d "$out/$name/${name}_Extra" ]; then mv "$out/$name/${name}_Extra" "$out/${name}_Extra"; fi
