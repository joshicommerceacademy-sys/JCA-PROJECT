import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { ArrowLeft, Search } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import type { ExamResult } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

// Reports > Results > "Results of this exam": a plain list of the exam's candidates with their score.
// The candidate's name is highlighted - clicking it opens the page where that candidate's answers can be corrected.
export default function ResultsEditList() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const ids = params.get("ids") || ""
  const label = params.get("label") || "Results of this exam"
  const [search, setSearch] = React.useState("")

  const { data, isLoading, isError } = useQuery<ExamResult[]>({
    queryKey: ["results", { ids, edit: true }],
    queryFn: () => adminApi.results.list({ examIds: ids }),
    enabled: !!ids,
  })

  const needle = search.trim().toLowerCase()
  const list = (data || []).filter((r) => !needle || r.student_name.toLowerCase().includes(needle))

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{label}</h1>
        </div>
        <Button variant="outline" onClick={() => navigate(-1)}><ArrowLeft className="size-4" /> Back</Button>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">Candidates ({list.length})</CardTitle>
          <div className="relative w-56">
            <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search name..." className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Candidate Name</TableHead>
                <TableHead className="text-right">Score</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!ids && <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">No exam selected. Go back and open an exam from Results.</TableCell></TableRow>}
              {isLoading && <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">Loading...</TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={2} className="text-center text-destructive">Could not load the results.</TableCell></TableRow>}
              {!!ids && !isLoading && !isError && list.length === 0 && (
                <TableRow><TableCell colSpan={2} className="text-center text-muted-foreground">No results yet.</TableCell></TableRow>
              )}
              {list.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link
                      to={`/admin/results/edit/${r.id}`}
                      className="cursor-default font-medium text-inherit no-underline hover:no-underline"
                    >
                      {r.student_name}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right font-medium">{r.marks_obtained} / {r.total_marks}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
