FROM public.ecr.aws/lambda/python:3.12

# Install lean runtime dependencies for OR-Tools CP-SAT + AWS SDK
COPY requirements-lambda.txt ${LAMBDA_TASK_ROOT}/
RUN pip install --no-cache-dir -r ${LAMBDA_TASK_ROOT}/requirements-lambda.txt

# Copy API and OR-Tools solver modules preserving repo layout
COPY api/ ${LAMBDA_TASK_ROOT}/api/
COPY solver/ ${LAMBDA_TASK_ROOT}/solver/

# Ensure `store`, `workflow`, `seating.*`, and `handler` resolve identically to local runs
ENV PYTHONPATH="${LAMBDA_TASK_ROOT}/api:${LAMBDA_TASK_ROOT}/solver"
ENV LOCAL_MODE="0"

# Default entrypoint for the HTTP API Lambda
# Step Functions worker Lambdas override this via ImageConfig.Command:
#   - handler.validate_handler
#   - handler.solve_branch_handler
#   - handler.aggregate_handler
#   - handler.fail_handler
CMD ["app.lambda_handler"]