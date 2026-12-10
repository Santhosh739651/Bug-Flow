import api from './api';

export const githubService = {
  // Connection status & metadata
  async getConnectionStatus() {
    const response = await api.get('/github/connection/status');
    return response.data;
  },

  // Connect or update repository
  async connectRepository(config) {
    const response = await api.post('/github/connect', config);
    return response.data;
  },

  // Disconnect repository
  async disconnectRepository() {
    const response = await api.delete('/github/disconnect');
    return response.data;
  },

  // Trigger manual synchronization with GitHub
  async syncRepository() {
    const response = await api.post('/github/sync');
    return response.data;
  },

  // Get list of repositories
  async getRepositories() {
    const response = await api.get('/github/repositories');
    return response.data;
  },

  // Get commits with optional filtering
  async getCommits(params = {}) {
    const response = await api.get('/github/commits', { params });
    return response.data;
  },

  // Fetch live commits directly from connected GitHub repository
  async getRemoteCommits(params = {}) {
    const response = await api.get('/github/remote/commits', { params });
    return response.data;
  },

  // Get commits for specific bug
  async getBugCommits(bugId) {
    const response = await api.get(`/github/bugs/${bugId}/commits`);
    return response.data;
  },

  // Link commit to bug
  async linkBugCommit(bugId, commitData) {
    const response = await api.post(`/github/bugs/${bugId}/commits`, commitData);
    return response.data;
  },

  // Auto-link commits from GitHub referencing #<bugId>
  async autoLinkBugCommits(bugId) {
    const response = await api.post(`/github/bugs/${bugId}/commits/auto-link`);
    return response.data;
  },

  // Link commit by parsing '#<id>' references in commit message
  async linkCommitByReference(commitData) {
    const response = await api.post('/github/commits/link-reference', commitData);
    return response.data;
  },

  // Unlink commit from bug
  async unlinkBugCommit(bugId, commitId) {
    const response = await api.delete(`/github/bugs/${bugId}/commits/${commitId}`);
    return response.data;
  },

  // Get pull requests
  async getPullRequests(params = {}) {
    const response = await api.get('/github/pull-requests', { params });
    return response.data;
  },

  // Fetch live pull requests directly from connected GitHub repository
  async getRemotePullRequests(params = {}) {
    const response = await api.get('/github/remote/pull-requests', { params });
    return response.data;
  },

  // Get PRs for specific bug
  async getBugPullRequests(bugId) {
    const response = await api.get(`/github/bugs/${bugId}/pull-requests`);
    return response.data;
  },

  // Link PR to bug
  async linkBugPullRequest(bugId, prData) {
    const response = await api.post(`/github/bugs/${bugId}/pull-requests`, prData);
    return response.data;
  },

  // Unlink PR from bug
  async unlinkBugPullRequest(bugId, prId) {
    const response = await api.delete(`/github/bugs/${bugId}/pull-requests/${prId}`);
    return response.data;
  },

  // Get development activity feed
  async getDevelopmentActivity(params = {}) {
    const response = await api.get('/github/activity', { params });
    return response.data;
  },

  // --- Two-Way GitHub Issues Synchronization ---
  async getGitHubIssues(params = {}) {
    const response = await api.get('/github/issues', { params });
    return response.data;
  },

  async syncAllIssuesToGitHub() {
    const response = await api.post('/github/issues/sync');
    return response.data;
  },

  async getBugGitHubIssue(bugId) {
    const response = await api.get(`/github/bugs/${bugId}/issue`);
    return response.data;
  },

  async syncBugIssueToGitHub(bugId) {
    const response = await api.post(`/github/bugs/${bugId}/issue/sync`);
    return response.data;
  },

  async getDeveloperMappings() {
    const response = await api.get('/github/developers/mapping');
    return response.data;
  },

  async updateDeveloperMapping(userId, githubUsername) {
    const response = await api.put(`/github/developers/${userId}/mapping`, {
      github_username: githubUsername || null,
    });
    return response.data;
  },

  async getBugBranches(bugId) {
    const response = await api.get(`/github/bugs/${bugId}/branches`);
    return response.data;
  },
};

export default githubService;
