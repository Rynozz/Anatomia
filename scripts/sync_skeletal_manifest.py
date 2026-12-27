#!/usr/bin/env python3
"""Add the 5 mirrored right-hand phalanges and reference-chart aliases to manifest.json."""
import json
import re
from pathlib import Path

TARGETS = (
    Path("web-atlas/public/models/zanatomy/manifest.json"),
    Path("web-atlas/public/models/zanatomy-female/manifest.json"),
)

MIRRORED_SPECS = (
    ("z_mirror_proximal_phalanx_of_first_finger_of_hand_r",
     "Proximal phalanx of first finger of hand (Left)",
     "Proximal phalanx of first finger of hand (Right)",
     "proximal_phalanx_of_first_finger_of_hand_r",
     ["Proximal phalanx of thumb (Right)", "thumb proximal phalanx"]),
    ("z_mirror_distal_phalanx_of_first_finger_of_hand_r",
     "Distal phalanx of first finger of hand (Left)",
     "Distal phalanx of first finger of hand (Right)",
     "distal_phalanx_of_first_finger_of_hand_r",
     ["Distal phalanx of thumb (Right)", "thumb distal phalanx"]),
    ("z_mirror_proximal_phalanx_of_second_finger_of_hand_r",
     "Proximal phalanx of second finger of hand (Left)",
     "Proximal phalanx of second finger of hand (Right)",
     "proximal_phalanx_of_second_finger_of_hand_r",
     ["Proximal phalanx of index finger (Right)", "index finger proximal phalanx"]),
    ("z_mirror_middle_phalanx_of_second_finger_of_hand_r",
     "Middle phalanx of second finger of hand (Left)",
     "Middle phalanx of second finger of hand (Right)",
     "middle_phalanx_of_second_finger_of_hand_r",
     ["Middle phalanx of index finger (Right)", "index finger middle phalanx"]),
    ("z_mirror_distal_phalanx_of_second_finger_of_hand_r",
     "Distal phalanx of second finger of hand (Left)",
     "Distal phalanx of second finger of hand (Right)",
     "distal_phalanx_of_second_finger_of_hand_r",
     ["Distal phalanx of index finger (Right)", "index finger distal phalanx"]),
)

ORD_C = {
    1: ("1st", "first"), 2: ("2nd", "second"), 3: ("3rd", "third"),
    4: ("4th", "fourth"), 5: ("5th", "fifth"), 6: ("6th", "sixth"), 7: ("7th", "seventh"),
}
ORD_T = {
    1: ("1st", "first"), 2: ("2nd", "second"), 3: ("3rd", "third"), 4: ("4th", "fourth"),
    5: ("5th", "fifth"), 6: ("6th", "sixth"), 7: ("7th", "seventh"), 8: ("8th", "eighth"),
    9: ("9th", "ninth"), 10: ("10th", "tenth"), 11: ("11th", "eleventh"), 12: ("12th", "twelfth"),
}
ORD_L = {
    1: ("1st", "first"), 2: ("2nd", "second"), 3: ("3rd", "third"),
    4: ("4th", "fourth"), 5: ("5th", "fifth"),
}
RIB_WORDS = {w: f"{n}{('st' if n==1 else 'nd' if n==2 else 'rd' if n==3 else 'th')} rib" for n, (_, w) in ORD_T.items()}
VERT_RE = re.compile(r"^vertebra ([ctl])(\d+)$")


def aliases_for(name: str) -> list[str]:
    low = (name or "").lower().strip()
    out: list[str] = []
    if low.startswith("hip bone"):
        out.extend(["ilium", "ischium", "pubis", "hipbone", "pelvic girdle", "coxal bone"])
    elif low == "atlas (c1)":
        out.extend(["1st cervical vertebra", "first cervical vertebra", "cervical vertebra 1"])
    elif low == "axis (c2)":
        out.extend(["2nd cervical vertebra", "second cervical vertebra", "cervical vertebra 2"])
    else:
        m = VERT_RE.match(low)
        if m:
            grp, num = m.group(1), int(m.group(2))
            table = ORD_C if grp == "c" else (ORD_T if grp == "t" else ORD_L)
            region = "cervical" if grp == "c" else ("thoracic" if grp == "t" else "lumbar")
            if num in table:
                out.extend([f"{table[num][0]} {region} vertebra", f"{table[num][1]} {region} vertebra"])
    if low.startswith("clavicle"):
        out.extend(["shoulder girdle", "collarbone"])
    elif low.startswith("scapula"):
        out.extend(["shoulder girdle", "shoulder blade"])
    elif low.startswith("patella"):
        out.append("kneecap")
    elif low == "intra-articular ligament of head of rib":
        out.append("Intra-articular ligament of head of rib (Left)")
    elif "first finger of hand" in low:
        out.append("thumb")
    elif "second finger of hand" in low:
        out.append("index finger")
    elif "first finger of foot" in low:
        out.extend(["big toe", "hallux"])
    for word, short in RIB_WORDS.items():
        if low.startswith(f"{word} rib"):
            out.append(short)
            break
    return out


def merge_aliases(obj: dict, extra: list[str]) -> bool:
    if not extra:
        return False
    cur = list(obj.get("aliases") or [])
    changed = False
    for a in extra:
        if a not in cur:
            cur.append(a)
            changed = True
    if changed:
        obj["aliases"] = cur
    return changed


def sync_file(mp: Path) -> None:
    if not mp.exists():
        print(f"SKIP missing: {mp}")
        return
    d = json.loads(mp.read_text())
    parts = d.get("parts") or []
    concepts = d.get("concepts") or []
    part_by_id = {p.get("id"): p for p in parts}
    left_part_by_name = {
        (p.get("name") or "").lower(): p
        for p in parts if p.get("system") == "skeletal"
    }
    concept_by_id = {c.get("id"): c for c in concepts}

    added_parts = 0
    for zid, left_nm, right_nm, fallback_cid, extra in MIRRORED_SPECS:
        lp = left_part_by_name.get(left_nm.lower())
        cid = lp.get("conceptId") if lp and lp.get("conceptId") else fallback_cid
        if zid not in part_by_id:
            pt = {"id": zid, "conceptId": cid, "name": right_nm, "system": "skeletal", "aliases": list(extra)}
            parts.append(pt)
            part_by_id[zid] = pt
            added_parts += 1
        else:
            merge_aliases(part_by_id[zid], extra)

        c = concept_by_id.get(cid)
        if c is not None:
            elems = list(c.get("elements") or [])
            if zid not in elems:
                elems.append(zid)
                c["elements"] = elems
        else:
            new_c = {"id": cid, "name": right_nm.replace(" (Right)", ""), "elements": [zid], "aliases": list(extra)}
            concepts.append(new_c)
            concept_by_id[cid] = new_c

    aliased_parts = 0
    concept_extra: dict[str, list[str]] = {}
    for pt in parts:
        if pt.get("system") != "skeletal":
            continue
        extra = aliases_for(pt.get("name") or "")
        if merge_aliases(pt, extra):
            aliased_parts += 1
        cid = pt.get("conceptId")
        if cid and pt.get("aliases"):
            concept_extra.setdefault(cid, []).extend(pt["aliases"])

    aliased_concepts = 0
    for c in concepts:
        extra = aliases_for(c.get("name") or "") + concept_extra.get(c.get("id") or "", [])
        if merge_aliases(c, extra):
            aliased_concepts += 1

    skel_total = sum(1 for pt in parts if pt.get("system") == "skeletal")
    for se in d.get("systems") or []:
        if se.get("id") == "skeletal":
            se["count"] = skel_total

    d["parts"] = parts
    d["concepts"] = concepts
    mp.write_text(json.dumps(d, indent=2))
    print(f"{mp}: skeletal={skel_total} added_mirrored={added_parts} aliased_parts={aliased_parts} aliased_concepts={aliased_concepts}")


if __name__ == "__main__":
    for target in TARGETS:
        sync_file(target)
