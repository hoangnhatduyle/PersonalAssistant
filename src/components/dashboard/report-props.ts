/** Which report is open is the page's business: one at a time. */
export interface ReportProps {
  open: boolean;
  onToggle: () => void;
}
