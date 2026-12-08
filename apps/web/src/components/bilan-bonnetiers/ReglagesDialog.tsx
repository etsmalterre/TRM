// Production › Bilan bonnetiers: the objectives and who is followed, in one
// form dialog (mps_designer § 18.A). An objective is a percentage, dated from
// today on by the API: a past period keeps the objective it had.
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiFetch } from '@/lib/api'
import { AIDES, AVEC_OBJECTIF, BASE, LIBELLES, useReglages } from './donnees'

type AvecObjectif = (typeof AVEC_OBJECTIF)[number]
type Saisie = Record<AvecObjectif, string>

export function ReglagesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, isLoading } = useReglages(open)
  const qc = useQueryClient()
  const [saisie, setSaisie] = useState<Saisie | null>(null)
  const [suivis, setSuivis] = useState<Set<number>>(new Set())
  const [erreur, setErreur] = useState<string | null>(null)

  // The form starts from what is in force, each time the dialog opens.
  useEffect(() => {
    if (!open || !data) return
    setSaisie(Object.fromEntries(AVEC_OBJECTIF.map((i) => [i, data.objectifs[i] === null ? '' : String(data.objectifs[i]).replace('.', ',')])) as Saisie)
    setSuivis(new Set(data.bonnetiers.filter((b) => b.suivi).map((b) => b.id)))
    setErreur(null)
  }, [open, data])

  const enregistrer = useMutation({
    mutationFn: (corps: unknown) => apiFetch(`${BASE}/reglages`, { method: 'PUT', body: JSON.stringify(corps) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bilan-bonnetiers-trm'] })
      onClose()
    },
    onError: () => setErreur('Les réglages n’ont pas pu être enregistrés.'),
  })

  const valider = () => {
    if (!saisie || !data) return
    const objectifs: Partial<Record<AvecObjectif, number | null>> = {}
    for (const i of AVEC_OBJECTIF) {
      const t = saisie[i].trim().replace(',', '.')
      if (t === '') { objectifs[i] = null; continue }
      const v = Number(t)
      if (!Number.isFinite(v) || v < 0 || v > 300) {
        setErreur(`« ${LIBELLES[i]} » : un pourcentage entre 0 et 300.`)
        return
      }
      objectifs[i] = v
    }
    const exclus = data.bonnetiers.filter((b) => !suivis.has(b.id)).map((b) => b.id)
    enregistrer.mutate({ objectifs, exclus })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg" onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Target className="h-5 w-5 text-accent" />
            Objectifs du bilan
          </DialogTitle>
        </DialogHeader>
        {isLoading || !saisie || !data ? (
          <div className="mt-4 flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-accent" /></div>
        ) : (
          <div className="mt-4 space-y-5">
            <div>
              <p className="text-xs text-muted-foreground mb-2">
                En pourcentage, laissé vide sans objectif. Les tâches n’en ont pas : leur objectif est que chacun fasse sa part, 100 %. Les jours à l’heure non plus : la règle, c’est tous les jours. Les pièces laissées sont une estimation, lue face aux autres. Un objectif vaut à partir d’aujourd’hui : un bilan passé garde les siens.
              </p>
              <div className="grid grid-cols-[1fr_6rem] items-center gap-x-3 gap-y-1.5">
                {AVEC_OBJECTIF.map((i) => (
                  <label key={i} className="contents">
                    <span className="text-sm" title={AIDES[i]}>{LIBELLES[i]}</span>
                    <span className="relative">
                      <input
                        inputMode="decimal"
                        value={saisie[i]}
                        onChange={(e) => setSaisie({ ...saisie, [i]: e.target.value })}
                        className="h-8 w-full rounded-md border border-input bg-white pl-2 pr-6 text-right text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <p className="text-sm font-medium mb-1">Bonnetiers suivis</p>
              <p className="text-xs text-muted-foreground mb-2">Les régleurs ne le sont jamais. Une tâche d’un bonnetier non suivi ne compte pour personne.</p>
              <div className="grid grid-cols-2 gap-1.5">
                {data.bonnetiers.map((b) => (
                  <label key={b.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <Checkbox
                      checked={suivis.has(b.id)}
                      onCheckedChange={(c) => {
                        const s = new Set(suivis)
                        if (c) s.add(b.id)
                        else s.delete(b.id)
                        setSuivis(s)
                      }}
                    />
                    {b.prenom} {b.nom}
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
        {erreur && <p className="mt-3 text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={valider} disabled={!saisie || enregistrer.isPending}>
            {enregistrer.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
