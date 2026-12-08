import api from './api';

export const sprintService = {
  // Fetch all sprints
  async getSprints() {
    const response = await api.get('/sprints');
    return response.data;
  },

  // Get sprint by ID
  async getSprint(sprintId) {
    const response = await api.get(`/sprints/${sprintId}`);
    return response.data;
  },

  // Create new sprint
  async createSprint(sprintData) {
    const response = await api.post('/sprints', sprintData);
    return response.data;
  },

  // Update existing sprint
  async updateSprint(sprintId, sprintData) {
    const response = await api.put(`/sprints/${sprintId}`, sprintData);
    return response.data;
  },

  // Delete sprint
  async deleteSprint(sprintId) {
    const response = await api.delete(`/sprints/${sprintId}`);
    return response.data;
  },

  // Get all unassigned backlog issues
  async getBacklog() {
    const response = await api.get('/backlog');
    return response.data;
  },

  // Assign issues to sprint
  async assignIssuesToSprint(sprintId, issueIds) {
    const response = await api.post(`/sprints/${sprintId}/issues`, {
      issue_ids: issueIds,
    });
    return response.data;
  },

  // Remove single issue from sprint back to backlog
  async removeIssueFromSprint(sprintId, bugId) {
    const response = await api.delete(`/sprints/${sprintId}/issues/${bugId}`);
    return response.data;
  },
};

export default sprintService;
