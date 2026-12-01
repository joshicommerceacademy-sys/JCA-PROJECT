import * as React from "react"
import { Link } from "react-router-dom"
import { ArrowLeft, Copy, Search } from "lucide-react"
import { toast } from "sonner"
import { api, getErrorMessage } from "@/api/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

type Found = { fullName: string; applicationId: string }

// Track Your Application > Find tracking number: type the mobile number or Gmail ID used at registration and the
// candidate's name and tracking number appear (only those two things).
export default function StudentFindTracking() {
  const [contact, setContact] = React.useState("")
  const [loading, setLoading] = React.useState(false)
  const [results, setResults] = React.useState<Found[] | null>(null)

  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setLoading(true)
    setResults(null)
    try {
      const r = await api.post("/public/find-application", { contact })
      setResults(r.data.data || [])
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-svh bg-background px-4 py-8">
      <div className="mx-auto flex max-w-xl flex-col gap-6">
        <Button asChild variant="ghost" className="self-start"><Link to="/student/track"><ArrowLeft className="size-4" /> Back to Track Your Application</Link></Button>

        <Card className="shadow-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-2xl"><Search className="size-6 text-primary" /> Find Tracking Number</CardTitle>
            <CardDescription>Enter the mobile number or Gmail ID you registered with.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="flex flex-col gap-3" onSubmit={search}>
              <Label htmlFor="contact">Mobile number or Gmail ID</Label>
              <Input id="contact" value={contact} onChange={(e) => setContact(e.target.value)} placeholder="98XXXXXXXX or name@gmail.com" autoComplete="off" required />
              <Button type="submit" disabled={loading || !contact.trim()}>{loading ? "Searching..." : "Find"}</Button>
            </form>
          </CardContent>
        </Card>

        {results && results.length === 0 && (
          <Card><CardContent className="p-5 text-sm text-muted-foreground">No registration was found for this mobile number or Gmail ID.</CardContent></Card>
        )}

        {results && results.length > 0 && (
          <Card>
            <CardHeader><CardTitle className="text-base">Your tracking number</CardTitle></CardHeader>
            <CardContent className="flex flex-col divide-y">
              {results.map((r) => (
                <div key={r.applicationId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium">{r.fullName}</p>
                    <button
                      type="button"
                      className="flex items-center gap-1.5 font-mono text-lg font-semibold"
                      onClick={() => { navigator.clipboard?.writeText(r.applicationId); toast.success("Tracking number copied") }}
                    >
                      {r.applicationId} <Copy className="size-4 text-muted-foreground" />
                    </button>
                  </div>
                  <Button asChild size="sm"><Link to={`/student/track/${encodeURIComponent(r.applicationId)}`}>Track</Link></Button>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
