import api from './api';

export const reportService = {
  // Fetch real-time report metrics by report type
  async getReport(reportType = 'Issue Summary Report') {
    const response = await api.get(
      `/reports?report_type=${encodeURIComponent(reportType)}`
    );
    return response.data;
  },

  // Download PDF report
  async downloadPdf(reportType = 'Issue Summary Report') {
    const response = await api.get(
      `/reports/export-pdf?report_type=${encodeURIComponent(reportType)}`,
      {
        responseType: 'blob',
      }
    );

    // Create a blob URL and trigger download in browser
    const blob = new Blob([response.data], { type: 'application/pdf' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = reportType.replace(/\s+/g, '_').replace(/[\/\\]/g, '_');
    link.href = url;
    link.setAttribute('download', `BugFlow_${safeName}_Report.pdf`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    return true;
  },
};

export default reportService;
