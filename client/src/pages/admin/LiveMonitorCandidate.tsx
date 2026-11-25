import CandidateDetailsView from "@/components/admin/CandidateDetailsView"

// Live Monitor > (candidate name): the same page as in Attendance, plus the live status, IP address and seat.
export default function LiveMonitorCandidate() {
  return <CandidateDetailsView live />
}
