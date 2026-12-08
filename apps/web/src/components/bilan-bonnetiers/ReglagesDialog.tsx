// Production › Bilan bonnetiers: who the bilan follows (mps_designer § 18.A).
// There is no objective to set any more (Vincent 2026-12-08): every figure is
// read against its rule, 100 % of his part, 20 min of pause, every day on time.
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { apiFetch } from '@/lib/api'
import { BASE, useReglages } from './donnees'

export function ReglagesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, isLoading } = useReglages(open)
  const qc = useQueryClient()
  const [suivis, setSuivis] = useState<Set<number> | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)

  // The form starts from what is saved, each time the dialog opens.
  useEffect(() => {
    if (!open || !data) return
    setSuivis(new Set(data.bonnetiers.filter((b) => b.suivi).map((b) => b.id)))
    setErreur(null)
  }, [open, data])

  const enregistrer = useMutation({
    mutationFn: (corps: unknown) => apiFetch(`${BASE}/reglages`, { method: 'PUT', body: JSON.stringify(corps) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['bilan-bonnetiers-trm'] })
      onClose()
    },
    onError: () => setErreur('La liste n’a pas pu être enregistrée.'),
  })

  const valider = () => {
    if (!suivis || !data) return
    enregistrer.mutate({ exclus: data.bonnetiers.filter((b) => !suivis.has(b.id)).map((b) => b.id) })
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-w-lg" onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-accent" />
            Bonnetiers suivis
          </DialogTitle>
        </DialogHeader>
        {isLoading || !suivis || !data ? (
          <div className="mt-4 flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-accent" /></div>
        ) : (
          <div className="mt-4">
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
        )}
        {erreur && <p className="mt-3 text-sm text-destructive">{erreur}</p>}
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Annuler</Button>
          <Button onClick={valider} disabled={!suivis || enregistrer.isPending}>
            {enregistrer.isPending && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
