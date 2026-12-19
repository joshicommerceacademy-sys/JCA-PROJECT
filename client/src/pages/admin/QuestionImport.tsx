import * as React from "react"
import { useParams, Link, useNavigate } from "react-router-dom"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { ArrowLeft } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import PdfQuestionImport from "@/components/admin/PdfQuestionImport"

// Accepts one question per line, fields separated by tabs (pasted straight from a spreadsheet) or commas:
// Question, Option A, Option B, Option C, Option D, Correct Answer, Marks (optional), Difficulty (optional).
function parseImportRows(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = (line.includes("\t") ? line.split("\t") : line.split(",")).map((p) => p.trim())
      const [questionText, optionA, optionB, optionC, optionD, correctAnswer, marks, difficulty] = parts
      return { questionText, optionA, optionB, optionC, optionD, correctAnswer, marks, difficulty }
    })
}

// "Bulk Import Questions": a page of its own (Question Bank > upload icon on a bank). Upload a PDF - Marathi and
// English both work - or paste rows from a spreadsheet. Everything found is shown here for review before it is added.
export default function QuestionImport() {
  const { id } = useParams<{ id: string }>()
  const bankId = Number(id)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: banks, isLoading } = useQuery({ queryKey: ["question-banks"], queryFn: () => adminApi.questionBanks.list() })
  const bank = banks?.find((b) => b.id === bankId)
  const [importText, setImportText] = React.useState("")

  const done = () => navigate("/admin/questions")

  const importMutation = useMutation({
    mutationFn: () => adminApi.questions.bulkImport(bankId, parseImportRows(importText)),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["questions"] })
      queryClient.invalidateQueries({ queryKey: ["question-banks"] })
      toast.success(`Imported ${result.createdCount} question(s)${result.skipped.length ? `, skipped ${result.skipped.length}` : ""}`)
      done()
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col gap-4 p-4 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" asChild>
          <Link to="/admin/questions"><ArrowLeft className="size-4" /> Back to Question Bank</Link>
        </Button>
        {bank && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{bank.name}</Badge>
            {bank.subject && <Badge variant="outline">{bank.subject}</Badge>}
            <Badge variant="outline">{bank.language || "English"}</Badge>
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Bulk Import Questions</CardTitle>
          <CardDescription>
            {bank ? <>Questions are added to <span className="font-medium text-foreground">{bank.name}</span>. </> : null}
            Upload a PDF, or paste questions from a spreadsheet.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading && <p className="py-8 text-center text-muted-foreground">Loading...</p>}
          {!isLoading && !bank && <p className="py-8 text-center text-destructive">This question bank was not found.</p>}
          {bank && (
            <Tabs defaultValue="pdf">
              <TabsList>
                <TabsTrigger value="pdf">Upload PDF</TabsTrigger>
                <TabsTrigger value="paste">Paste / CSV</TabsTrigger>
              </TabsList>
              <TabsContent value="pdf" className="pt-3">
                <PdfQuestionImport bankId={bankId} onDone={done} />
              </TabsContent>
              <TabsContent value="paste" className="pt-3">
                <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); importMutation.mutate() }}>
                  <p className="text-sm text-muted-foreground">
                    One question per line, fields separated by tabs (paste straight from a spreadsheet) or commas: Question, Option A,
                    Option B, Option C, Option D, Correct Answer (A-D), Marks (optional), Difficulty (optional).
                  </p>
                  <Textarea
                    rows={12}
                    placeholder={"What is 2+2?, 3, 4, 5, 6, B, 2, easy"}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    required
                  />
                  <div className="flex justify-end">
                    <Button type="submit" disabled={importMutation.isPending || !importText.trim()}>
                      {importMutation.isPending ? "Importing..." : "Import"}
                    </Button>
                  </div>
                </form>
              </TabsContent>
            </Tabs>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
