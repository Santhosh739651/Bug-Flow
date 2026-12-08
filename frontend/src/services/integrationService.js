import api from './api';

export const integrationService = {
  // GitHub Integration
  async getGitHubIntegration() {
    const response = await api.get('/integrations/github');
    return response.data;
  },

  async updateGitHubIntegration(config) {
    const response = await api.post('/integrations/github', config);
    return response.data;
  },

  async getBugCommits(bugId) {
    const response = await api.get(`/bugs/${bugId}/commits`);
    return response.data;
  },

  async linkBugCommit(bugId, commitData) {
    const response = await api.post(`/bugs/${bugId}/commits`, commitData);
    return response.data;
  },

  async unlinkBugCommit(bugId, commitId) {
    const response = await api.delete(`/bugs/${bugId}/commits/${commitId}`);
    return response.data;
  },

  // CI/CD Integration
  async getCICDBuilds() {
    const response = await api.get('/integrations/ci/builds');
    return response.data;
  },

  async recordCICDBuild(buildData) {
    const response = await api.post('/integrations/ci/builds', buildData);
    return response.data;
  },

  async simulateCICDRun() {
    const response = await api.post('/integrations/ci/simulate');
    return response.data;
  },

  async syncCICD() {
    const response = await api.post('/integrations/ci/sync');
    return response.data;
  },
};

export default integrationService;
