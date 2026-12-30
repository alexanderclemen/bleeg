#!/bin/sh
# Download the recordings of the demos into a folder: sh demos/fetch.sh FOLDER   (about 1 GB)
# Licences and citations are in the scripts that use them.
set -e
cd "${1:?folder}"
mkdir -p eegmmidb sleep-edfx erpbci ds006018 edfd
P=https://physionet-open.s3.amazonaws.com O=https://s3.amazonaws.com/openneuro.org
get() { [ -s "$2" ] || { curl -sSf --retry 3 "$1" -o "$2.part" && mv "$2.part" "$2"; }; }
for s in $(seq -w 1 20); do for r in 01 02 04 08 12; do
  get $P/eegmmidb/1.0.0/S0$s/S0${s}R$r.edf eegmmidb/S0${s}R$r.edf; done; done
for f in SC4001E0-PSG SC4001EC-Hypnogram; do get $P/sleep-edfx/1.0.0/sleep-cassette/$f.edf sleep-edfx/$f.edf; done
for s in $(seq -w 1 12); do for r in 1 2 3 4 5; do case $s-$r in 09-5|11-2) continue;; esac  # not in the database
  get $P/erpbci/1.0.0/s$s/rc0$r.edf erpbci/s${s}rc0$r.edf; done; done
for s in 001 013 014 015 016 017 018 020 021 022 023 024; do for e in eeg vhdr vmrk; do
  f=sub-${s}_task-auditoryoddball_eeg.$e; get $O/ds006018/sub-$s/eeg/$f ds006018/$f; done; done
f=sub-030_ses-2_task-auditory_ieeg.edf; get $O/ds006234/sub-030/ses-2/ieeg/$f edfd/$f
