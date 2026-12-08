import api from './api';

export const cicdService = {
  async getRepositoryInfo() {
    const response = await api.get('/cicd/repository');
    return response.data;
  },

  async getWorkflowRuns(params = {}) {
    const response = await api.get('/cicd/workflows/runs', { params });
    return response.data;
  },

  async getLatestWorkflowStatus(params = {}) {
    const response = await api.get('/cicd/workflows/latest', { params });
    return response.data;
  },

  async getExecutionHistory(params = {}) {
    const response = await api.get('/cicd/history', { params });
    return response.data;
  },

  async getCommits(params = {}) {
    const response = await api.get('/cicd/commits', { params });
    return response.data;
  },

  async getCommitDetail(sha) {
    const response = await api.get(`/cicd/commits/${sha}`);
    return response.data;
  },

  async getPullRequests(params = {}) {
    const response = await api.get('/cicd/pull-requests', { params });
    return response.data;
  },

  async getTestResults() {
    const response = await api.get('/cicd/test-results');
    return response.data;
  },

  async runAutomatedTestSuite() {
    const response = await api.post('/cicd/test-results/run');
    return response.data;
  },

  async dispatchWorkflow(params = {}) {
    const response = await api.post('/cicd/workflows/dispatch', null, { params });
    return response.data;
  },

  async getRelatedIssues() {
    const response = await api.get('/cicd/related-issues');
    return response.data;
  },
};

export default cicdService;
