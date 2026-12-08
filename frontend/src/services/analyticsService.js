import api from './api';

export const analyticsService = {
  async getProjectAnalytics(filters = {}) {
    const params = {};
    if (filters.project_name && filters.project_name !== 'ALL') params.project_name = filters.project_name;
    if (filters.status && filters.status !== 'ALL') params.status = filters.status;
    if (filters.priority && filters.priority !== 'ALL') params.priority = filters.priority;
    if (filters.severity && filters.severity !== 'ALL') params.severity = filters.severity;
    if (filters.start_date) params.start_date = filters.start_date;
    if (filters.end_date) params.end_date = filters.end_date;
    const response = await api.get('/analytics/project', { params });
    return response.data;
  },

  async getQualityMetrics(filters = {}) {
    const params = {};
    if (filters.project_name && filters.project_name !== 'ALL') params.project_name = filters.project_name;
    if (filters.status && filters.status !== 'ALL') params.status = filters.status;
    if (filters.priority && filters.priority !== 'ALL') params.priority = filters.priority;
    if (filters.severity && filters.severity !== 'ALL') params.severity = filters.severity;
    if (filters.start_date) params.start_date = filters.start_date;
    if (filters.end_date) params.end_date = filters.end_date;
    const response = await api.get('/analytics/quality-metrics', { params });
    return response.data;
  },

  async getProjects() {
    const response = await api.get('/projects');
    return response.data;
  },

  async createProject(projectData) {
    const response = await api.post('/projects', projectData);
    return response.data;
  },

  async getProjectWiseIssues(projectName = 'BugFlow Core') {
    const response = await api.get('/projects/issues', {
      params: { project_name: projectName },
    });
    return response.data;
  },
};

export default analyticsService;
