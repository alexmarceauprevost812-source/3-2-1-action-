"""Clone une voix avec Qwen3-TTS (licence Apache 2.0), sur l'ordinateur et gratuitement.

Entrée : un objet JSON sur stdin (UTF-8) :
  {"texte": "...", "reference": "C:/.../voix.wav", "texte_reference": "..." | null,
   "sortie": "C:/.../sortie.wav", "modele": "Qwen/Qwen3-TTS-12Hz-0.6B-Base", "langue": "French"}
Sortie : un objet JSON sur la dernière ligne de stdout ({"fichier", "secondes", "appareil"} ou {"erreur"}).

À n'utiliser que sur ta propre voix, ou sur la voix de quelqu'un qui t'a donné sa permission.
"""
import json
import sys


def main():
    demande = json.loads(sys.stdin.read())
    texte = demande["texte"].strip()
    reference = demande["reference"]
    texte_reference = (demande.get("texte_reference") or "").strip()
    sortie = demande["sortie"]
    modele = demande.get("modele") or "Qwen/Qwen3-TTS-12Hz-0.6B-Base"
    langue = demande.get("langue") or "French"

    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel

    if torch.cuda.is_available():
        appareil, dtype = "cuda:0", torch.bfloat16
    else:
        appareil, dtype = "cpu", torch.float32

    # Pas de FlashAttention sous Windows : on prend l'attention standard de PyTorch (sdpa).
    model = Qwen3TTSModel.from_pretrained(
        modele, device_map=appareil, dtype=dtype, attn_implementation="sdpa"
    )
    options = {"ref_audio": reference}
    if texte_reference:
        options["ref_text"] = texte_reference
        options["x_vector_only_mode"] = False
    else:
        # Sans le texte de l'enregistrement, on garde seulement le « timbre » de la voix.
        options["x_vector_only_mode"] = True

    wavs, sr = model.generate_voice_clone(text=texte, language=langue, **options)
    sf.write(sortie, wavs[0], sr)
    print(json.dumps({
        "fichier": sortie,
        "secondes": round(len(wavs[0]) / sr, 2),
        "appareil": "carte graphique" if appareil.startswith("cuda") else "processeur",
        "mode": "voix complète" if texte_reference else "timbre seulement",
    }, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except ModuleNotFoundError as e:
        print(json.dumps({"erreur": f"Module manquant : {e.name}. Lance scripts\\installer-clonage.ps1."}, ensure_ascii=False))
    except Exception as e:  # noqa: BLE001
        print(json.dumps({"erreur": f"{type(e).__name__}: {e}"[:600]}, ensure_ascii=False))
