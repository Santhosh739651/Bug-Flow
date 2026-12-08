import api from './api';

export const bugService = {
  // Fetch bugs with filtering, search, and pagination
  async getBugs(params = {}) {
    const queryParams = new URLSearchParams();
    if (params.status && params.status !== 'ALL') {
      queryParams.append('status', params.status);
    }
    if (params.priority && params.priority !== 'ALL') {
      queryParams.append('priority', params.priority);
    }
    if (params.issue_type && params.issue_type !== 'ALL') {
      queryParams.append('issue_type', params.issue_type);
    }
    if (params.severity && params.severity !== 'ALL') {
      queryParams.append('severity', params.severity);
    }
    if (params.affected_module && params.affected_module !== 'ALL') {
      queryParams.append('affected_module', params.affected_module);
    }
    if (params.sprint_id !== undefined && params.sprint_id !== 'ALL') {
      queryParams.append('sprint_id', params.sprint_id);
    }
    if (params.search && params.search.trim() !== '') {
      queryParams.append('search', params.search.trim());
    }
    if (params.skip !== undefined) {
      queryParams.append('skip', params.skip);
    }
    if (params.limit !== undefined) {
      queryParams.append('limit', params.limit);
    }
    if (params.assigned_to) {
      queryParams.append('assigned_to', params.assigned_to);
    }
    if (params.assignment && params.assignment !== 'ALL') {
      queryParams.append('assignment', params.assignment);
    }
    if (params.start_date) {
      queryParams.append('start_date', params.start_date);
    }
    if (params.end_date) {
      queryParams.append('end_date', params.end_date);
    }

    const queryString = queryParams.toString();
    const url = queryString ? `/bugs?${queryString}` : '/bugs';
    const response = await api.get(url);
    return response.data;
  },

  // Get list of eligible developers for assignment
  async getDevelopers() {
    const response = await api.get('/developers');
    return response.data;
  },

  // Get single bug by ID
  async getBug(bugId) {
    const response = await api.get(`/bugs/${bugId}`);
    return response.data;
  },

  // Create a new bug
  async createBug(bugData) {
    const response = await api.post('/bugs', bugData);
    return response.data;
  },

  // Full or partial update of bug
  async updateBug(bugId, updateData) {
    const response = await api.put(`/bugs/${bugId}`, updateData);
    return response.data;
  },

  // Status update (backend expects query parameter new_status)
  async updateBugStatus(bugId, newStatus) {
    const response = await api.patch(
      `/bugs/${bugId}/status?new_status=${encodeURIComponent(newStatus)}`
    );
    return response.data;
  },

  // Assign bug to developer (or unassign if null/0)
  async assignBug(bugId, assignedToUserId) {
    const payload = assignedToUserId ? { assigned_to: Number(assignedToUserId) } : { assigned_to: null };
    const response = await api.patch(`/bugs/${bugId}/assign`, payload);
    return response.data;
  },

  // Delete bug
  async deleteBug(bugId) {
    const response = await api.delete(`/bugs/${bugId}`);
    return response.data;
  },

  // Get comments for a bug
  async getComments(bugId) {
    const response = await api.get(`/bugs/${bugId}/comments`);
    return response.data;
  },

  // Add comment to a bug
  async addComment(bugId, content) {
    const response = await api.post(`/bugs/${bugId}/comments`, { content });
    return response.data;
  },

  // Get attachments for a bug
  async getAttachments(bugId) {
    const response = await api.get(`/bugs/${bugId}/attachments`);
    return response.data;
  },

  // Upload attachment file
  async uploadAttachment(bugId, file) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await api.post(`/bugs/${bugId}/attachments`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  // Delete attachment
  async deleteAttachment(attachmentId) {
    const response = await api.delete(`/attachments/${attachmentId}`);
    return response.data;
  },

  // Get activity log / audit trail for a bug
  async getActivities(bugId) {
    const response = await api.get(`/bugs/${bugId}/activities`);
    return response.data;
  },

  // Get aggregated bug statistics
  async getStats() {
    const response = await api.get('/bugs/stats');
    return response.data;
  },
};

export default bugService;
