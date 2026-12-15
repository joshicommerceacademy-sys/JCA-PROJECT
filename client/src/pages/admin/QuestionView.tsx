import * as React from "react"
import { useParams, Link } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { ArrowLeft, CheckCircle2 } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import type { Question } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { QuestionText } from "@/components/QuestionText"

// "Show Question": one question, full screen, exactly as a candidate would see it on the exam page -
// table, graph or balance sheet rendered in full, not just a one-line preview. Reached from the Eye
// icon on a row in Question Bank > All Questions.
export default function QuestionView() {
  const { id } = useParams<{ id: string }>()

  const { data: question, isLoading } = useQuery<Question>({
    queryKey: ["question", id],
    queryFn: () => adminApi.questions.get(Number(id)),
    enabled: !!id,
  })

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-4 p-4 sm:p-8">
      <div className="flex items-center justify-between">
        <Button variant="outline" asChild>
          <Link to="/admin/questions"><ArrowLeft className="size-4" /> Back to Question Bank</Link>
        </Button>
        {question && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <Badge variant="outline">{question.bank_name}</Badge>
            <Badge variant="outline">{question.marks} mark{question.marks === 1 ? "" : "s"}</Badge>
            <Badge variant="outline" className="capitalize">{question.difficulty}</Badge>
            <Badge variant={question.status === "published" ? "success" : "secondary"}>{question.status}</Badge>
          </div>
        )}
      </div>

      {isLoading && <p className="py-12 text-center text-muted-foreground">Loading question...</p>}

      {question && (
        <Card>
          <CardContent className="flex flex-col gap-5 p-5 sm:p-7">
            <QuestionText text={question.question_text} className="text-base font-medium" />

            <div className="grid gap-3 sm:grid-cols-2">
              {([["A", question.option_a], ["B", question.option_b], ["C", question.option_c], ["D", question.option_d]] as const).map(
                ([letter, text]) => (
                  <div
                    key={letter}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-sm ${question.correct_answer === letter ? "border-success/50 bg-success/10" : ""}`}
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs text-muted-foreground">{letter}</span>
                    <span className="flex-1">{text}</span>
                    {question.correct_answer === letter && <CheckCircle2 className="size-4 shrink-0 text-success" />}
                  </div>
                )
              )}
            </div>

            {question.explanation && (
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <span className="font-medium">Explanation: </span>{question.explanation}
              </div>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>Bank: {question.bank_name}</span>
              {question.subject && <span>Subject: {question.subject}</span>}
              <span>Standard: {question.standard_name}</span>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
