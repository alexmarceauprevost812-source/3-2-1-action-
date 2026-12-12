"""Transcrit un son ou une vidéo avec Whisper (faster-whisper), sur l'ordinateur.

Sortie : un objet JSON sur stdout (texte, langue, segments avec début/fin, mots).
Essaie la carte graphique (CUDA) et retombe sur le processeur si ça ne marche pas.
"""
import argparse
import json
import sys


def transcrire(fichier, modele, langue, appareil, mots):
    from faster_whisper import WhisperModel

    if appareil == "auto":
        essais = [("cuda", "float16"), ("cpu", "int8")]
    elif appareil == "cuda":
        essais = [("cuda", "float16")]
    else:
        essais = [("cpu", "int8")]

    derniere_erreur = None
    for device, compute in essais:
        try:
            model = WhisperModel(modele, device=device, compute_type=compute)
            segments, info = model.transcribe(
                fichier,
                language=None if langue == "auto" else langue,
                vad_filter=True,
                word_timestamps=mots,
                beam_size=5,
            )
            # Le générateur fait le vrai travail : on le vide ici, dans le try,
            # pour qu'une DLL CUDA manquante fasse aussi retomber sur le processeur.
            liste = []
            for s in segments:
                item = {"debut": round(s.start, 2), "fin": round(s.end, 2), "texte": s.text.strip()}
                if mots and s.words:
                    item["mots"] = [
                        {"debut": round(w.start, 2), "fin": round(w.end, 2), "mot": w.word.strip()}
                        for w in s.words
                    ]
                liste.append(item)
            return {
                "texte": " ".join(s["texte"] for s in liste).strip(),
                "langue": info.language,
                "duree_secondes": round(info.duration, 2),
                "segments": liste,
                "appareil": device,
                "modele": modele,
            }
        except Exception as e:  # noqa: BLE001
            derniere_erreur = f"{device}: {e}"
    raise RuntimeError(derniere_erreur or "Whisper a échoué.")


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    p = argparse.ArgumentParser()
    p.add_argument("--fichier", required=True)
    p.add_argument("--modele", default="small")
    p.add_argument("--langue", default="fr")
    p.add_argument("--appareil", default="auto", choices=["auto", "cuda", "cpu"])
    p.add_argument("--mots", action="store_true")
    a = p.parse_args()
    try:
        import faster_whisper  # noqa: F401
    except ImportError:
        print(json.dumps({"erreur": "faster-whisper n'est pas installé. Lance : python -m pip install faster-whisper"}))
        sys.exit(2)
    try:
        print(json.dumps(transcrire(a.fichier, a.modele, a.langue, a.appareil, a.mots), ensure_ascii=False))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"erreur": str(e)[-500:]}, ensure_ascii=False))
        sys.exit(1)


if __name__ == "__main__":
    main()
